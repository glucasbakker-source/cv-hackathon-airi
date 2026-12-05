from __future__ import annotations

import argparse
import csv
import hashlib
import math
import random
import re
import shutil
import sys
import tempfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from itertools import combinations
from pathlib import Path

import cv2
import numpy as np

try:
    from ml.banned_images import load_banned_tokens, matched_banned_token
except ImportError:
    from banned_images import load_banned_tokens, matched_banned_token

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
REQUIRED_SPLITS = ("train", "val")
SPLITS = ("train", "val", "test")

# Quotas from docs/BRIEF.md for the own hackathon dataset
BRIEF_QUOTAS: dict[str, dict[str, int]] = {
    "train": {"min_images": 150, "min_empty": 30, "min_boxes_per_class": 40},
    "val": {"min_images": 50, "min_empty": 10, "min_boxes_per_class": 15},
}

BRIEF_TOTAL_QUOTAS: dict[str, int] = {
    "min_images": 200,
    "min_positive": 160,
    "min_empty": 40,
    "min_boxes_per_class": 60,
}

# Палитра BGR для отрисовки рамок разных классов
PALETTE_BGR = [
    (56, 56, 255),
    (0, 215, 255),
    (0, 204, 102),
    (0, 144, 255),
    (211, 0, 148),
    (255, 191, 0),
    (128, 128, 240),
    (60, 179, 113),
]


@dataclass
class BoxRecord:
    class_id: int
    x: float
    y: float
    w: float
    h: float


@dataclass
class ImageRecord:
    split: str
    image_path: Path
    label_path: Path | None
    md5: str
    scene_id: str
    boxes: list[BoxRecord] = field(default_factory=list)
    is_background: bool = False


@dataclass
class AuditReport:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    records_by_split: dict[str, list[ImageRecord]] = field(default_factory=dict)
    present_splits: list[str] = field(default_factory=list)
    class_names: dict[int, str] = field(default_factory=dict)
    class_counts_by_split: dict[str, dict[int, int]] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return len(self.errors) == 0


def compute_md5(file_path: Path) -> str:
    hasher = hashlib.md5()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def extract_scene_id(stem: str, scene_regex: str | None = None) -> str:
    """
    Извлекает идентификатор сцены (scene_id) из имени файла без расширения.
    Примеры:
      scene01_frame001  -> scene01
      scene_02_00042    -> scene_02
      tr_pos_IMG_1339   -> tr_pos_IMG
      camA-room2-0015   -> camA-room2
    """
    if scene_regex:
        match = re.match(scene_regex, stem)
        if match:
            return match.group("scene") if "scene" in match.groupdict() else match.group(1)

    match = re.match(r"^(?P<scene>.+?)[_-](?:frame|img|shot|f)?\d+$", stem, flags=re.IGNORECASE)
    if match:
        return match.group("scene")

    for sep in ("_", "-"):
        if sep in stem:
            return stem.rsplit(sep, 1)[0]

    return stem


def load_class_names(data_dir: Path) -> dict[int, str]:
    """Читает имена классов из data.yaml (если файл присутствует в корне датасета)."""
    yaml_path = data_dir / "data.yaml"
    if not yaml_path.exists():
        return {}

    try:
        import yaml  # type: ignore
    except ImportError:
        return {}

    try:
        raw = yaml.safe_load(yaml_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}
        names = raw.get("names", {})
        if isinstance(names, list):
            return {idx: str(name) for idx, name in enumerate(names)}
        if isinstance(names, dict):
            return {int(k): str(v) for k, v in names.items()}
    except (OSError, OverflowError, TypeError, ValueError, yaml.YAMLError):
        return {}
    return {}


def resolve_split_dirs(data_dir: Path, split: str) -> tuple[Path | None, Path | None]:
    """
    Поддерживает стандартные структуры YOLO:
      1) <data_dir>/<split>/images и <data_dir>/<split>/labels
      2) <data_dir>/images/<split> и <data_dir>/labels/<split>
      3) <data_dir>/<split> (картинки и .txt в одной папке)
    """
    layout_a_img = data_dir / split / "images"
    layout_a_lbl = data_dir / split / "labels"
    if layout_a_img.is_dir():
        return layout_a_img, (layout_a_lbl if layout_a_lbl.is_dir() else None)

    layout_b_img = data_dir / "images" / split
    layout_b_lbl = data_dir / "labels" / split
    if layout_b_img.is_dir():
        return layout_b_img, (layout_b_lbl if layout_b_lbl.is_dir() else None)

    layout_c = data_dir / split
    if layout_c.is_dir():
        return layout_c, layout_c

    return None, None


def parse_yolo_label(
    label_path: Path,
    num_classes: int | None,
    errors: list[str],
    warnings: list[str],
) -> list[BoxRecord]:
    """Проверяет каждую строку YOLO .txt разметки на валидность координат и class_id."""
    boxes: list[BoxRecord] = []
    content = label_path.read_text(encoding="utf-8")

    for line_no, raw_line in enumerate(content.splitlines(), start=1):
        line = raw_line.strip()
        if not line:
            continue

        parts = line.split()
        if len(parts) != 5:
            errors.append(
                f"{label_path}:{line_no} — ожидалось 5 значений (class x y w h), получено {len(parts)}: '{line}'"
            )
            continue

        try:
            class_id = int(parts[0])
        except ValueError:
            errors.append(f"{label_path}:{line_no} — некорректный class_id '{parts[0]}' (ожидалось целое число)")
            continue

        if class_id < 0 or (num_classes is not None and class_id >= num_classes):
            limit_info = f"0..{num_classes - 1}" if num_classes is not None else ">= 0"
            errors.append(f"{label_path}:{line_no} — class_id={class_id} вне допустимого диапазона ({limit_info})")
            continue

        try:
            x, y, w, h = (float(v) for v in parts[1:])
        except ValueError:
            errors.append(f"{label_path}:{line_no} — координаты не являются числами: '{line}'")
            continue

        if not all(math.isfinite(v) for v in (x, y, w, h)):
            errors.append(f"{label_path}:{line_no} — обнаружены NaN/Inf координаты: '{line}'")
            continue

        if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
            errors.append(
                f"{label_path}:{line_no} — нарушение инвариантов (0<=x,y,w,h<=1, w>0, h>0): "
                f"x={x}, y={y}, w={w}, h={h}"
            )
            continue

        if (x - w / 2.0) < -1e-4 or (x + w / 2.0) > 1.0 + 1e-4 or (y - h / 2.0) < -1e-4 or (y + h / 2.0) > 1.0 + 1e-4:
            warnings.append(
                f"{label_path}:{line_no} — рамка выходит за границы кадра [0, 1]: x={x}, y={y}, w={w}, h={h}"
            )

        boxes.append(BoxRecord(class_id=class_id, x=x, y=y, w=w, h=h))

    return boxes


def _check_brief_quotas(
    report: AuditReport,
    target_class_ids: list[int],
    quotas: dict[str, dict[str, int]],
) -> None:
    """Проверяет квоты docs/BRIEF.md для train/val (фото, empty, рамки на класс)."""
    for split, rules in quotas.items():
        recs = report.records_by_split.get(split, [])
        n_imgs = len(recs)
        n_empty = sum(1 for r in recs if r.is_background)
        min_imgs = rules["min_images"]
        min_empty = rules["min_empty"]
        min_boxes = rules["min_boxes_per_class"]

        if n_imgs < min_imgs:
            report.errors.append(
                f"[QUOTA] Сплит '{split}': {n_imgs} фото < минимум {min_imgs} (docs/BRIEF.md)"
            )
        if n_empty < min_empty:
            report.errors.append(
                f"[QUOTA] Сплит '{split}': {n_empty} пустых (empty) фото < минимум {min_empty} (docs/BRIEF.md)"
            )

        split_counts = report.class_counts_by_split.get(split, {})
        for cid in target_class_ids:
            cnt = split_counts.get(cid, 0)
            cname = report.class_names.get(cid, f"cls_{cid}")
            if cnt < min_boxes:
                report.errors.append(
                    f"[QUOTA] Сплит '{split}', класс {cid} ({cname}): {cnt} рамок < минимум {min_boxes} (docs/BRIEF.md)"
                )

    # Общие рекомендации из docs/BRIEF.md (train + val)
    own_recs = report.records_by_split.get("train", []) + report.records_by_split.get("val", [])
    total_imgs = len(own_recs)
    total_empty = sum(1 for r in own_recs if r.is_background)
    total_pos = total_imgs - total_empty
    if total_pos < BRIEF_TOTAL_QUOTAS["min_positive"]:
        report.warnings.append(
            f"[QUOTA] Всего позитивных (непустых) фото в train+val: {total_pos} "
            f"< рекомендуемый минимум {BRIEF_TOTAL_QUOTAS['min_positive']} (docs/BRIEF.md)"
        )
    for cid in target_class_ids:
        total_cls = (
            report.class_counts_by_split.get("train", {}).get(cid, 0)
            + report.class_counts_by_split.get("val", {}).get(cid, 0)
        )
        if total_cls < BRIEF_TOTAL_QUOTAS["min_boxes_per_class"]:
            cname = report.class_names.get(cid, f"cls_{cid}")
            report.warnings.append(
                f"[QUOTA] Всего рамок класса {cid} ({cname}) в train+val: {total_cls} "
                f"< рекомендуемый минимум {BRIEF_TOTAL_QUOTAS['min_boxes_per_class']} (docs/BRIEF.md)"
            )


def audit_dataset(
    data_dir: Path,
    num_classes: int | None = None,
    scene_regex: str | None = None,
    require_background: bool = False,
    require_test: bool = False,
    check_quotas: bool = False,
    quotas: dict[str, dict[str, int]] | None = None,
) -> AuditReport:
    report = AuditReport()

    if not data_dir.exists():
        report.errors.append(f"Директория датасета не найдена: {data_dir}")
        return report

    class_names = load_class_names(data_dir)
    report.class_names = class_names
    if num_classes is None and class_names:
        num_classes = max(class_names.keys()) + 1

    # 1. Проверка структуры train / val (и опционального test) + валидности рамок
    for split in SPLITS:
        img_dir, lbl_dir = resolve_split_dirs(data_dir, split)
        if img_dir is None:
            if split in REQUIRED_SPLITS or require_test:
                report.errors.append(f"Отсутствует директория сплита '{split}' в {data_dir}")
                report.records_by_split[split] = []
            continue

        report.present_splits.append(split)

        if lbl_dir is None:
            report.errors.append(f"Отсутствует директория разметки (labels) для сплита '{split}'")
            report.records_by_split[split] = []
            continue

        images = sorted(p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS)
        if not images:
            report.errors.append(f"Сплит '{split}' не содержит изображений ({img_dir})")
            report.records_by_split[split] = []
            continue

        image_stems = {p.stem for p in images}
        for txt_file in sorted(lbl_dir.glob("*.txt")):
            if txt_file.stem not in image_stems:
                report.warnings.append(f"Сиротский файл разметки без изображения: {txt_file}")

        banned_tokens = load_banned_tokens()
        split_records: list[ImageRecord] = []
        for img_path in images:
            banned_hit = matched_banned_token(img_path, tokens=banned_tokens)
            if banned_hit is not None:
                report.errors.append(
                    f"[BANNED] [{split}] Запрещённое изображение {img_path.name} "
                    f"(правило '{banned_hit}' в configs/banned_images.txt)"
                )
            label_path = lbl_dir / f"{img_path.stem}.txt"
            boxes: list[BoxRecord] = []
            is_background = False

            if not label_path.exists():
                report.warnings.append(
                    f"[{split}] Отсутствует .txt для {img_path.name} (для background-кадров рекомендуется пустой .txt)"
                )
                is_background = True
                actual_label_path = None
            else:
                boxes = parse_yolo_label(label_path, num_classes, report.errors, report.warnings)
                is_background = len(boxes) == 0
                actual_label_path = label_path

            split_records.append(
                ImageRecord(
                    split=split,
                    image_path=img_path,
                    label_path=actual_label_path,
                    md5=compute_md5(img_path),
                    scene_id=extract_scene_id(img_path.stem, scene_regex=scene_regex),
                    boxes=boxes,
                    is_background=is_background,
                )
            )

        report.records_by_split[split] = split_records

    # Подсчёт рамок по классам в каждом присутствующем сплите
    seen_class_ids = sorted(
        {
            box.class_id
            for recs in report.records_by_split.values()
            for rec in recs
            for box in rec.boxes
        }
    )
    if num_classes is not None:
        target_class_ids = list(range(num_classes))
    elif class_names:
        target_class_ids = sorted(class_names.keys())
    elif check_quotas:
        target_class_ids = [0, 1, 2, 3]
    else:
        target_class_ids = seen_class_ids

    for split in report.present_splits:
        counts = Counter(box.class_id for rec in report.records_by_split.get(split, []) for box in rec.boxes)
        report.class_counts_by_split[split] = {cid: counts.get(cid, 0) for cid in target_class_ids}

    # Проверка наличия пустых кадров (background)
    total_bg = sum(sum(1 for r in recs if r.is_background) for recs in report.records_by_split.values())
    if total_bg == 0:
        msg = "В датасете не найдено ни одного пустого кадра (background) с пустым .txt"
        if require_background:
            report.errors.append(msg)
        else:
            report.warnings.append(msg)

    # 2. Проверка 0% Data Leakage по MD5-хэшам и префиксам сцен (scene_id)
    md5_by_split: dict[str, dict[str, list[Path]]] = {s: defaultdict(list) for s in report.present_splits}
    scenes_by_split: dict[str, dict[str, list[Path]]] = {s: defaultdict(list) for s in report.present_splits}

    for split in report.present_splits:
        recs = report.records_by_split.get(split, [])
        for rec in recs:
            md5_by_split[split][rec.md5].append(rec.image_path)
            scenes_by_split[split][rec.scene_id].append(rec.image_path)

        for md5_val, paths in md5_by_split[split].items():
            if len(paths) > 1:
                names = ", ".join(p.name for p in paths)
                report.warnings.append(f"[{split}] Дубликаты внутри одного сплита (MD5={md5_val[:8]}): {names}")

    for split_a, split_b in combinations(report.present_splits, 2):
        leaked_md5 = set(md5_by_split[split_a].keys()) & set(md5_by_split[split_b].keys())
        for md5_val in sorted(leaked_md5):
            files_a = ", ".join(p.name for p in md5_by_split[split_a][md5_val])
            files_b = ", ".join(p.name for p in md5_by_split[split_b][md5_val])
            report.errors.append(
                f"DATA LEAKAGE (MD5={md5_val}): пересечение между '{split_a}' [{files_a}] и '{split_b}' [{files_b}]"
            )

        leaked_scenes = set(scenes_by_split[split_a].keys()) & set(scenes_by_split[split_b].keys())
        for scene in sorted(leaked_scenes):
            files_a = ", ".join(p.name for p in scenes_by_split[split_a][scene])
            files_b = ", ".join(p.name for p in scenes_by_split[split_b][scene])
            report.errors.append(
                f"DATA LEAKAGE (scene_id='{scene}'): пересечение между '{split_a}' [{files_a}] и '{split_b}' [{files_b}]"
            )

    # 3. Проверка квот docs/BRIEF.md (если включена)
    if check_quotas:
        _check_brief_quotas(report, target_class_ids, quotas or BRIEF_QUOTAS)

    return report


def _to_portable_path(path: Path | None, base_dir: Path | None = None) -> str:
    if path is None:
        return ""
    if base_dir is not None:
        try:
            return path.resolve().relative_to(base_dir.resolve()).as_posix()
        except ValueError:
            pass
    try:
        return path.resolve().relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def save_splits_manifest(
    report: AuditReport,
    output_path: Path,
    base_dir: Path | None = None,
) -> Path:
    """Сохраняет манифест разбиения (configs/splits.csv) без абсолютных локальных путей."""
    class_ids = sorted(
        {
            cid
            for counts in report.class_counts_by_split.values()
            for cid in counts
        }
    )
    class_cols = [report.class_names.get(cid, f"cls_{cid}") for cid in class_ids]

    fieldnames = [
        "split",
        "filename",
        "image_path",
        "label_path",
        "scene_id",
        "md5",
        "is_background",
        "num_boxes",
        *class_cols,
    ]

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for split in SPLITS:
            recs = report.records_by_split.get(split, [])
            for rec in sorted(recs, key=lambda r: r.image_path.name):
                per_cls = Counter(b.class_id for b in rec.boxes)
                row: dict[str, object] = {
                    "split": rec.split,
                    "filename": rec.image_path.name,
                    "image_path": _to_portable_path(rec.image_path, base_dir=base_dir),
                    "label_path": _to_portable_path(rec.label_path, base_dir=base_dir),
                    "scene_id": rec.scene_id,
                    "md5": rec.md5,
                    "is_background": str(rec.is_background).lower(),
                    "num_boxes": len(rec.boxes),
                }
                for cid, col_name in zip(class_ids, class_cols, strict=True):
                    row[col_name] = per_cls.get(cid, 0)
                writer.writerow(row)

    return output_path


def render_preview_grid(
    records_by_split: dict[str, list[ImageRecord]],
    class_names: dict[int, str],
    output_path: Path,
    max_tiles: int = 6,
) -> Path | None:
    """Рисует сетку из превью-кадров с рамками и сохраняет её в runs/audit_preview.jpg."""
    selected: list[ImageRecord] = []
    pools = {split: list(recs) for split, recs in records_by_split.items() if recs}
    if not pools:
        return None

    while len(selected) < max_tiles and any(pools.values()):
        for split in SPLITS:
            if pools.get(split) and len(selected) < max_tiles:
                selected.append(pools[split].pop(0))

    tile_w, tile_h = 480, 360
    header_h = 34
    cols = min(3, len(selected))
    rows = math.ceil(len(selected) / cols)

    canvas = np.full((rows * (tile_h + header_h), cols * tile_w, 3), 28, dtype=np.uint8)

    for idx, rec in enumerate(selected):
        img = cv2.imread(str(rec.image_path))
        if img is None:
            img = np.zeros((tile_h, tile_w, 3), dtype=np.uint8)
        else:
            img = cv2.resize(img, (tile_w, tile_h), interpolation=cv2.INTER_AREA)

        for box in rec.boxes:
            x1 = max(0, int((box.x - box.w / 2.0) * tile_w))
            y1 = max(0, int((box.y - box.h / 2.0) * tile_h))
            x2 = min(tile_w - 1, int((box.x + box.w / 2.0) * tile_w))
            y2 = min(tile_h - 1, int((box.y + box.h / 2.0) * tile_h))

            color = PALETTE_BGR[box.class_id % len(PALETTE_BGR)]
            cv2.rectangle(img, (x1, y1), (x2, y2), color, 2)

            label = class_names.get(box.class_id, f"cls_{box.class_id}")
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            text_y = max(th + 6, y1)
            cv2.rectangle(img, (x1, text_y - th - 6), (x1 + tw + 8, text_y), color, -1)
            cv2.putText(img, label, (x1 + 4, text_y - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)

        tile = np.full((tile_h + header_h, tile_w, 3), 40, dtype=np.uint8)
        tile[header_h:, :] = img

        tag = "BG (0 boxes)" if rec.is_background else f"{len(rec.boxes)} box(es)"
        header_text = f"[{rec.split.upper()}] {rec.image_path.name} | {tag}"
        cv2.putText(tile, header_text, (10, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (235, 235, 235), 1, cv2.LINE_AA)

        r, c = divmod(idx, cols)
        y_off = r * (tile_h + header_h)
        x_off = c * tile_w
        canvas[y_off : y_off + tile_h + header_h, x_off : x_off + tile_w] = tile

    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    return output_path


def create_synthetic_dataset(root: Path, include_test: bool = True) -> Path:
    """Генерирует мини-набор синтетических кадров для --self-test."""
    root.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)
    (root / "data.yaml").write_text(
        "nc: 4\nnames:\n  0: apple\n  1: banana\n  2: pear\n  3: orange\n",
        encoding="utf-8",
    )

    samples = [
        ("train", "scene01_frame001.jpg", [(0, 0.30, 0.55, 0.22, 0.50), (1, 0.30, 0.25, 0.12, 0.14)]),
        ("train", "scene01_frame002.jpg", [(2, 0.68, 0.52, 0.24, 0.48)]),
        ("train", "scene02_frame001.jpg", []),  # background
        ("val", "scene03_frame001.jpg", [(1, 0.45, 0.30, 0.14, 0.16), (3, 0.45, 0.58, 0.26, 0.34)]),
        ("val", "scene03_frame002.jpg", []),  # background
    ]
    if include_test:
        samples.append(("test", "scene04_frame001.jpg", [(0, 0.52, 0.50, 0.30, 0.40)]))

    w_img, h_img = 640, 480
    for idx, (split, filename, boxes) in enumerate(samples):
        img_dir = root / split / "images"
        lbl_dir = root / split / "labels"
        img_dir.mkdir(parents=True, exist_ok=True)
        lbl_dir.mkdir(parents=True, exist_ok=True)

        grad_x = np.linspace(30 + idx * 12, 160 - idx * 8, w_img, dtype=np.uint8)
        grad_y = np.linspace(40 + idx * 10, 180 - idx * 6, h_img, dtype=np.uint8)
        bg = np.zeros((h_img, w_img, 3), dtype=np.uint8)
        bg[:, :, 0] = grad_x[None, :]
        bg[:, :, 1] = grad_y[:, None]
        bg[:, :, 2] = (80 + idx * 25) % 255
        noise = np.random.default_rng(100 + idx).integers(0, 18, size=(h_img, w_img, 3), dtype=np.uint8)
        bg = cv2.add(bg, noise)

        lines: list[str] = []
        for cls_id, xc, yc, bw, bh in boxes:
            x1 = int((xc - bw / 2.0) * w_img)
            y1 = int((yc - bh / 2.0) * h_img)
            x2 = int((xc + bw / 2.0) * w_img)
            y2 = int((yc + bh / 2.0) * h_img)
            fill_color = PALETTE_BGR[cls_id % len(PALETTE_BGR)]
            cv2.rectangle(bg, (x1, y1), (x2, y2), fill_color, -1)
            cv2.rectangle(bg, (x1, y1), (x2, y2), (255, 255, 255), 2)
            lines.append(f"{cls_id} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}")

        for gx in range(0, w_img, 80):
            cv2.line(bg, (gx, 0), (gx, h_img), (70, 70, 70), 1)
        rng.shuffle(lines)

        cv2.imwrite(str(img_dir / filename), bg)
        (lbl_dir / f"{Path(filename).stem}.txt").write_text(
            ("\n".join(lines) + "\n") if lines else "",
            encoding="utf-8",
        )

    return root


def inject_leakage_scenario(root: Path, target_split: str = "test") -> None:
    """
    Внедряет два независимых сценария утечки данных из train в target_split:
      1) Побитовая копия файла с другим именем (проверяет детектор по MD5).
      2) Новый уникальный кадр из сцены 'scene01' (проверяет детектор по scene_id).
    """
    dst_img_dir = root / target_split / "images"
    dst_lbl_dir = root / target_split / "labels"

    # 1. Копия файла из train с новым именем (MD5 совпадает, scene_id отличается)
    src_img = root / "train" / "images" / "scene01_frame001.jpg"
    src_lbl = root / "train" / "labels" / "scene01_frame001.txt"
    shutil.copy2(src_img, dst_img_dir / "renamed_copy_from_train.jpg")
    shutil.copy2(src_lbl, dst_lbl_dir / "renamed_copy_from_train.txt")

    # 2. Уникальный кадр из scene01 в target_split (MD5 отличается, scene_id='scene01' совпадает с train)
    unique_scene01_img = np.random.default_rng(999).integers(0, 255, size=(480, 640, 3), dtype=np.uint8)
    cv2.imwrite(str(dst_img_dir / "scene01_frame999.jpg"), unique_scene01_img)
    (dst_lbl_dir / "scene01_frame999.txt").write_text("0 0.500000 0.500000 0.200000 0.300000\n", encoding="utf-8")


def print_summary(
    report: AuditReport,
    preview_path: Path | None,
    manifest_path: Path | None = None,
) -> None:
    print("=== Аудит YOLO-датасета ===")
    if "test" not in report.present_splits:
        print("Режим: 2-сплитовый (train / val; опциональный test отсутствует)")

    total_images = 0
    total_boxes = 0
    total_bg = 0

    for split in report.present_splits:
        recs = report.records_by_split.get(split, [])
        n_imgs = len(recs)
        n_boxes = sum(len(r.boxes) for r in recs)
        n_bg = sum(1 for r in recs if r.is_background)
        n_pos = n_imgs - n_bg
        n_scenes = len({r.scene_id for r in recs})
        total_images += n_imgs
        total_boxes += n_boxes
        total_bg += n_bg
        print(
            f"  {split:<5}: {n_imgs:4d} кадров ({n_pos:4d} pos, {n_bg:3d} empty) | "
            f"{n_boxes:5d} рамок | {n_scenes:3d} сцен (scene_id)"
        )
        cls_counts = report.class_counts_by_split.get(split, {})
        if cls_counts:
            breakdown = ", ".join(
                f"{report.class_names.get(cid, f'cls_{cid}')}={cnt}"
                for cid, cnt in sorted(cls_counts.items())
            )
            print(f"         классы: {breakdown}")

    print(
        f"  ИТОГО: {total_images:4d} кадров ({total_images - total_bg:4d} pos, {total_bg:3d} empty) | "
        f"{total_boxes:5d} рамок"
    )
    if preview_path:
        print(f"\nПревью-сетка сохранена: {preview_path}")
    if manifest_path:
        print(f"Манифест разбиения сохранён: {manifest_path}")

    if report.warnings:
        print(f"\nПредупреждения ({len(report.warnings)}):")
        for w in report.warnings:
            print(f"  [WARN] {w}")

    if report.errors:
        print(f"\nОшибки ({len(report.errors)}):")
        for err in report.errors:
            print(f"  [ERROR] {err}")
        print("\n[FAIL] Аудит не пройден (exit code 1).")
    else:
        print("\n[OK] Аудит успешно пройден: структура, рамки, квоты и 0% Data Leakage подтверждены.")


def run_self_test(
    num_classes: int | None,
    scene_regex: str | None,
    preview_out: Path,
) -> int:
    with tempfile.TemporaryDirectory(prefix="yolo_audit_selftest_") as tmp_dir:
        tmp_base = Path(tmp_dir)
        tmp_root = create_synthetic_dataset(tmp_base / "ds_3split", include_test=True)
        class_names = load_class_names(tmp_root)

        # Этап 1: проверка чистого 3-сплитового датасета
        print("[Self-Test 1/3] Проверка чистого синтетического датасета (train/val/test)...")
        clean_report = audit_dataset(
            data_dir=tmp_root,
            num_classes=num_classes,
            scene_regex=scene_regex,
            require_background=True,
            require_test=True,
            check_quotas=False,
        )
        preview_path = render_preview_grid(clean_report.records_by_split, class_names, preview_out, max_tiles=6)
        print_summary(clean_report, preview_path)

        if not clean_report.ok:
            print("\n[SELF-TEST FAIL] Чистый синтетический датасет неожиданно не прошёл аудит.")
            return 1

        # Этап 2: негативный тест — подкладываем утечку (копию файла + кадр scene01) из train в test
        print("\n" + "=" * 64)
        print("[Self-Test 2/3] Проверка детектора утечек (MD5 + scene_id)...")
        inject_leakage_scenario(tmp_root, target_split="test")

        leak_report = audit_dataset(
            data_dir=tmp_root,
            num_classes=num_classes,
            scene_regex=scene_regex,
            require_background=True,
            require_test=True,
            check_quotas=False,
        )

        md5_caught = any("DATA LEAKAGE (MD5=" in err for err in leak_report.errors)
        scene_caught = any("DATA LEAKAGE (scene_id='scene01')" in err for err in leak_report.errors)

        if leak_report.ok or not (md5_caught and scene_caught):
            print("\n[SELF-TEST FAIL] Детектор утечек НЕ сработал должным образом!")
            print(f"  report.ok={leak_report.ok}, md5_caught={md5_caught}, scene_caught={scene_caught}")
            return 1

        # Этап 3: 2-сплитовый режим (train/val без test) + проверка квот + экспорт splits.csv
        print("\n" + "=" * 64)
        print("[Self-Test 3/3] Проверка 2-сплитового режима (train/val), квот BRIEF.md и splits.csv...")
        tmp_2split = create_synthetic_dataset(tmp_base / "ds_2split", include_test=False)
        report_2s = audit_dataset(
            data_dir=tmp_2split,
            num_classes=num_classes,
            scene_regex=scene_regex,
            require_background=True,
            require_test=False,
            check_quotas=False,
        )
        if not report_2s.ok or report_2s.present_splits != ["train", "val"]:
            print(f"\n[SELF-TEST FAIL] 2-сплитовый режим не сработал: ok={report_2s.ok}, splits={report_2s.present_splits}")
            return 1

        quota_report = audit_dataset(
            data_dir=tmp_2split,
            num_classes=num_classes,
            scene_regex=scene_regex,
            require_background=True,
            require_test=False,
            check_quotas=True,
        )
        if quota_report.ok or not any("[QUOTA]" in err for err in quota_report.errors):
            print("\n[SELF-TEST FAIL] Проверка квот docs/BRIEF.md не перехватила недобор кадров/рамок!")
            return 1

        manifest_file = tmp_base / "splits.csv"
        save_splits_manifest(report_2s, manifest_file, base_dir=tmp_2split)
        manifest_rows = list(csv.DictReader(manifest_file.open("r", encoding="utf-8")))
        if len(manifest_rows) != 5:
            print(f"\n[SELF-TEST FAIL] Ожидалось 5 строк в splits.csv, получено {len(manifest_rows)}")
            return 1

        print(
            "\n[SELF-TEST OK] Все 3 этапа пройдены: 3-сплит, перехват утечек (MD5+scene_id), "
            "2-сплит без test, квоты docs/BRIEF.md и экспорт splits.csv."
        )
        return 0


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Аудит YOLO-датасета на корректность разметки, квоты docs/BRIEF.md и 0% Data Leakage."
    )
    parser.add_argument("--data-dir", type=Path, default=Path("data/own_work"), help="Путь к корневой папке датасета")
    parser.add_argument("--num-classes", type=int, default=None, help="Количество классов (иначе берётся из data.yaml)")
    parser.add_argument("--scene-regex", type=str, default=None, help="Регулярное выражение для извлечения scene_id")
    parser.add_argument(
        "--require-background",
        action="store_true",
        help="Считать отсутствие пустых кадров (background) критической ошибкой",
    )
    parser.add_argument(
        "--require-test",
        action="store_true",
        help="Требовать обязательного наличия сплита test (по умолчанию test опционален)",
    )
    parser.add_argument(
        "--check-quotas",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Проверять квоты docs/BRIEF.md (train >=150/30/40, val >=50/10/15)",
    )
    parser.add_argument(
        "--manifest-out",
        type=Path,
        default=None,
        help="Путь для сохранения манифеста разбиения CSV (например, configs/splits.csv)",
    )
    parser.add_argument(
        "--preview-out",
        type=Path,
        default=Path("runs/audit_preview.jpg"),
        help="Путь для сохранения проверочной картинки-сетки",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Запустить самопроверку на синтетических данных (3-сплит, утечки, 2-сплит, квоты, splits.csv)",
    )
    parser.add_argument(
        "--simulate-leak",
        action="store_true",
        help="Создать временный датасет с утечкой и завершиться с exit code 1 (демонстрация падения)",
    )
    args = parser.parse_args()

    if args.self_test:
        sys.exit(run_self_test(args.num_classes, args.scene_regex, args.preview_out))

    if args.simulate_leak:
        with tempfile.TemporaryDirectory(prefix="yolo_audit_leak_") as tmp_dir:
            tmp_root = create_synthetic_dataset(Path(tmp_dir), include_test=True)
            inject_leakage_scenario(tmp_root, target_split="test")
            report = audit_dataset(
                data_dir=tmp_root,
                num_classes=args.num_classes,
                scene_regex=args.scene_regex,
                require_background=True,
                require_test=True,
                check_quotas=False,
            )
            print_summary(report, preview_path=None)
            sys.exit(0 if report.ok else 1)

    report = audit_dataset(
        data_dir=args.data_dir,
        num_classes=args.num_classes,
        scene_regex=args.scene_regex,
        require_background=args.require_background,
        require_test=args.require_test,
        check_quotas=args.check_quotas,
    )
    preview_path = render_preview_grid(report.records_by_split, report.class_names, args.preview_out, max_tiles=6)
    manifest_path = None
    if args.manifest_out is not None and report.present_splits:
        manifest_path = save_splits_manifest(report, args.manifest_out, base_dir=args.data_dir)

    print_summary(report, preview_path, manifest_path=manifest_path)
    sys.exit(0 if report.ok else 1)


if __name__ == "__main__":
    main()
