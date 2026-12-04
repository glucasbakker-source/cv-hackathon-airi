from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import shutil
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import yaml
from PIL import Image, ImageOps

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
    HEIF_ENABLED = True
except ImportError:
    HEIF_ENABLED = False

DEFAULT_CONFIG_PATH = Path("configs/data_pipeline.yaml")
SUPPORTED_IMAGE_EXTENSIONS = {
    ".heic",
    ".heif",
    ".jpg",
    ".jpeg",
    ".png",
    ".bmp",
    ".webp",
    ".tif",
    ".tiff",
}

TARGET_CLASS_NAMES: dict[int, str] = {
    0: "apple",
    1: "banana",
    2: "pear",
    3: "orange",
}

DEFAULT_OIV7_MAP: dict[str, int] = {
    "apple": 0,
    "banana": 1,
    "pear": 2,
    "orange": 3,
}

# Order is critical: process val FIRST so any train/val overlap is ALWAYS dropped from train.
RAW_SOURCES: list[tuple[str, str, str, bool]] = [
    ("val_pos", "val", "va_pos_", True),
    ("val_empty", "val", "va_emp_", False),
    ("train_pos", "train", "tr_pos_", True),
    ("train_empty", "train", "tr_emp_", False),
]

# Distinct BGR colors for the 4 fruit classes
CLASS_COLORS_BGR: dict[int, tuple[int, int, int]] = {
    0: (50, 50, 235),    # apple -> red
    1: (0, 215, 255),    # banana -> yellow
    2: (40, 200, 70),    # pear -> green
    3: (0, 140, 255),    # orange -> orange
}


@dataclass
class DetectionBox:
    class_id: int
    xc: float
    yc: float
    w: float
    h: float
    conf: float


@dataclass
class KeptImage:
    split: str
    source_group: str
    is_positive: bool
    source_path: Path
    output_image_path: Path
    output_label_path: Path
    raw_md5: str
    jpeg_md5: str
    dhash: int
    width: int
    height: int
    detections: list[DetectionBox] = field(default_factory=list)
    review_bucket: str | None = None
    review_reasons: list[str] = field(default_factory=list)


@dataclass
class DroppedRecord:
    split: str
    source_group: str
    source_path: str
    reason: str
    matched_with: str | None = None
    hamming_distance: int | None = None
    detail: str | None = None


def load_pipeline_config(config_path: Path) -> dict[str, Any]:
    if not config_path.exists():
        return {}
    raw = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    return raw if isinstance(raw, dict) else {}


def compute_bytes_md5(data: bytes) -> str:
    return hashlib.md5(data).hexdigest()


def compute_file_md5(path: Path) -> str:
    hasher = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def compute_dhash(img: Image.Image, hash_size: int = 8) -> int:
    """Computes a 64-bit (8x8) horizontal difference hash (dHash)."""
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.uint8)
    diff = pixels[:, 1:] > pixels[:, :-1]
    bits = 0
    for val in diff.flat:
        bits = (bits << 1) | int(val)
    return bits


def hamming_distance(hash_a: int, hash_b: int) -> int:
    return (hash_a ^ hash_b).bit_count()


def normalize_and_encode_jpeg(
    image_path: Path,
    max_side: int = 1280,
    jpeg_quality: int = 92,
    dhash_size: int = 8,
) -> tuple[bytes, int, int, int]:
    """
    Loads an image (including HEIC), applies EXIF transpose -> RGB,
    downscales the longest side to max_side, computes dHash, and encodes clean JPEG bytes.
    """
    with Image.open(image_path) as raw_img:
        img = ImageOps.exif_transpose(raw_img).convert("RGB")
        w, h = img.size
        longest = max(w, h)
        if longest > max_side:
            scale = max_side / float(longest)
            new_w = max(1, round(w * scale))
            new_h = max(1, round(h * scale))
            img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
            w, h = new_w, new_h

        dhash = compute_dhash(img, hash_size=dhash_size)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=jpeg_quality)
        return buf.getvalue(), dhash, w, h


def classify_prelabel_bucket(
    detections: list[DetectionBox],
    easy_conf: float = 0.65,
) -> tuple[str, list[str]]:
    """
    Splits positive photos into:
      - easy_single: exactly 1 box, conf >= easy_conf, class != banana (1)
      - hard_review: 0 boxes, >=2 boxes, any banana, or any conf < easy_conf
    """
    reasons: list[str] = []
    if len(detections) == 0:
        reasons.append("zero_boxes")
    elif len(detections) >= 2:
        reasons.append(f"multi_boxes({len(detections)})")

    if any(det.class_id == 1 for det in detections):
        reasons.append("has_banana")

    if any(det.conf < easy_conf for det in detections):
        min_conf = min(det.conf for det in detections)
        reasons.append(f"low_conf({min_conf:.2f})")

    if not reasons and len(detections) == 1:
        return "easy_single", ["single_non_banana_high_conf"]

    return "hard_review", reasons


def build_oiv7_class_mapping(
    model_names: dict[int, str] | list[str],
    name_to_target: dict[str, int] | None = None,
) -> dict[int, int]:
    """Builds {oiv7_class_id: target_class_id} dynamically from model.names."""
    wanted = {k.strip().lower(): int(v) for k, v in (name_to_target or DEFAULT_OIV7_MAP).items()}
    names_dict = (
        {idx: name for idx, name in enumerate(model_names)}
        if isinstance(model_names, list)
        else {int(k): str(v) for k, v in model_names.items()}
    )

    mapping: dict[int, int] = {}
    found_targets: set[int] = set()
    for oiv_id, oiv_name in names_dict.items():
        key = oiv_name.strip().lower()
        if key in wanted:
            target_id = wanted[key]
            mapping[oiv_id] = target_id
            found_targets.add(target_id)

    missing = sorted(set(wanted.values()) - found_targets)
    if missing:
        missing_names = [TARGET_CLASS_NAMES.get(m, str(m)) for m in missing]
        raise ValueError(f"Could not find target classes in model.names: {missing_names}")

    return mapping


def find_duplicate(
    raw_md5: str,
    jpeg_md5: str,
    dhash: int,
    pool: list[KeptImage],
    dhash_threshold: int,
) -> tuple[str, KeptImage, int] | None:
    """Checks exact MD5 (raw or normalized JPEG) first, then dHash <= threshold."""
    for existing in pool:
        if raw_md5 == existing.raw_md5 or jpeg_md5 == existing.jpeg_md5:
            return ("md5", existing, 0)
    for existing in pool:
        dist = hamming_distance(dhash, existing.dhash)
        if dist <= dhash_threshold:
            return ("dhash", existing, dist)
    return None


def verify_zero_train_val_overlap(
    train_records: list[KeptImage],
    val_records: list[KeptImage],
    dhash_threshold: int,
) -> None:
    """Hard post-check guaranteeing 0% MD5 and dHash overlap between train and val."""
    val_raw_md5 = {r.raw_md5 for r in val_records}
    val_jpeg_md5 = {r.jpeg_md5 for r in val_records}

    for tr in train_records:
        if tr.raw_md5 in val_raw_md5 or tr.jpeg_md5 in val_jpeg_md5:
            raise RuntimeError(f"CRITICAL LEAKAGE: exact MD5 overlap found for {tr.output_image_path.name}")
        for va in val_records:
            dist = hamming_distance(tr.dhash, va.dhash)
            if dist <= dhash_threshold:
                raise RuntimeError(
                    f"CRITICAL LEAKAGE: dHash overlap (dist={dist} <= {dhash_threshold}) "
                    f"between {tr.output_image_path.name} and {va.output_image_path.name}"
                )


def prepare_and_deduplicate(
    raw_dir: Path,
    out_dir: Path,
    max_side: int = 1280,
    jpeg_quality: int = 92,
    dhash_size: int = 8,
    dhash_threshold: int = 4,
    progress_every: int = 100,
) -> tuple[dict[str, list[KeptImage]], list[DroppedRecord], dict[str, int]]:
    """
    Converts, normalizes, and deduplicates all raw photos into out_dir/{train,val}/images.
    Always processes val before train so cross-split duplicates are removed from train.
    """
    if not raw_dir.exists():
        raise FileNotFoundError(f"Raw dataset directory not found: {raw_dir}")

    # Clean output split directories (never touch raw_dir)
    for split in ("train", "val"):
        for sub in ("images", "labels"):
            target_dir = out_dir / split / sub
            if target_dir.exists():
                shutil.rmtree(target_dir)
            target_dir.mkdir(parents=True, exist_ok=True)

    kept_by_split: dict[str, list[KeptImage]] = {"val": [], "train": []}
    dropped: list[DroppedRecord] = []
    raw_counts: dict[str, int] = {}
    used_stems: dict[str, set[str]] = {"val": set(), "train": set()}

    t_start = time.perf_counter()
    processed_images = 0

    for source_group, split, prefix, is_positive in RAW_SOURCES:
        src_dir = raw_dir / source_group
        if not src_dir.is_dir():
            raise FileNotFoundError(f"Expected raw subfolder not found: {src_dir}")

        all_files = sorted(p for p in src_dir.iterdir() if p.is_file())
        image_files: list[Path] = []
        for path in all_files:
            if path.suffix.lower() in SUPPORTED_IMAGE_EXTENSIONS:
                image_files.append(path)
            else:
                dropped.append(
                    DroppedRecord(
                        split=split,
                        source_group=source_group,
                        source_path=path.as_posix(),
                        reason="non_image_skipped",
                        detail=f"Unsupported extension: {path.suffix}",
                    )
                )

        raw_counts[source_group] = len(image_files)
        print(f"[Prepare] Processing {source_group}: {len(image_files)} image(s)...", flush=True)

        for src_path in image_files:
            processed_images += 1
            if src_path.suffix.lower() in {".heic", ".heif"} and not HEIF_ENABLED:
                raise RuntimeError("pillow-heif is not installed; cannot decode HEIC files.")

            try:
                raw_md5 = compute_file_md5(src_path)
                jpeg_bytes, dhash, width, height = normalize_and_encode_jpeg(
                    src_path,
                    max_side=max_side,
                    jpeg_quality=jpeg_quality,
                    dhash_size=dhash_size,
                )
                jpeg_md5 = compute_bytes_md5(jpeg_bytes)
            except (OSError, ValueError, RuntimeError) as exc:
                dropped.append(
                    DroppedRecord(
                        split=split,
                        source_group=source_group,
                        source_path=src_path.as_posix(),
                        reason="decode_error",
                        detail=str(exc),
                    )
                )
                continue

            # 1. Cross-split check first when processing train (val takes strict priority)
            if split == "train":
                cross_hit = find_duplicate(
                    raw_md5=raw_md5,
                    jpeg_md5=jpeg_md5,
                    dhash=dhash,
                    pool=kept_by_split["val"],
                    dhash_threshold=dhash_threshold,
                )
                if cross_hit is not None:
                    kind, matched, dist = cross_hit
                    reason = f"{kind}_train_val_overlap"
                    dropped.append(
                        DroppedRecord(
                            split=split,
                            source_group=source_group,
                            source_path=src_path.as_posix(),
                            reason=reason,
                            matched_with=matched.output_image_path.name,
                            hamming_distance=dist,
                        )
                    )
                    print(
                        f"  [LEAK PREVENTED] Dropped {src_path.name} from train ({reason}, "
                        f"dist={dist}, matches val/{matched.output_image_path.name})",
                        flush=True,
                    )
                    continue

            # 2. Within-split deduplication check
            within_hit = find_duplicate(
                raw_md5=raw_md5,
                jpeg_md5=jpeg_md5,
                dhash=dhash,
                pool=kept_by_split[split],
                dhash_threshold=dhash_threshold,
            )
            if within_hit is not None:
                kind, matched, dist = within_hit
                dropped.append(
                    DroppedRecord(
                        split=split,
                        source_group=source_group,
                        source_path=src_path.as_posix(),
                        reason=f"{kind}_within_{split}",
                        matched_with=matched.output_image_path.name,
                        hamming_distance=dist,
                    )
                )
                continue

            # 3. Assign unique clean filename with required prefix
            base_stem = f"{prefix}{src_path.stem}"
            stem = base_stem
            suffix_idx = 2
            while stem in used_stems[split]:
                stem = f"{base_stem}_{suffix_idx}"
                suffix_idx += 1
            used_stems[split].add(stem)

            out_img_path = out_dir / split / "images" / f"{stem}.jpg"
            out_lbl_path = out_dir / split / "labels" / f"{stem}.txt"
            out_img_path.write_bytes(jpeg_bytes)

            kept_by_split[split].append(
                KeptImage(
                    split=split,
                    source_group=source_group,
                    is_positive=is_positive,
                    source_path=src_path,
                    output_image_path=out_img_path,
                    output_label_path=out_lbl_path,
                    raw_md5=raw_md5,
                    jpeg_md5=jpeg_md5,
                    dhash=dhash,
                    width=width,
                    height=height,
                )
            )

            if progress_every > 0 and processed_images % progress_every == 0:
                elapsed = time.perf_counter() - t_start
                print(
                    f"  [Prepare] {processed_images} images processed in {elapsed:.1f}s "
                    f"(kept val={len(kept_by_split['val'])}, train={len(kept_by_split['train'])})",
                    flush=True,
                )

    # Hard verification of 0% train/val overlap
    verify_zero_train_val_overlap(
        train_records=kept_by_split["train"],
        val_records=kept_by_split["val"],
        dhash_threshold=dhash_threshold,
    )

    elapsed_total = time.perf_counter() - t_start
    print(
        f"[Prepare] Done in {elapsed_total:.1f}s | kept train={len(kept_by_split['train'])}, "
        f"val={len(kept_by_split['val'])} | dropped={len(dropped)} | 0% train/val overlap verified.",
        flush=True,
    )
    return kept_by_split, dropped, raw_counts


def write_empty_labels(kept_by_split: dict[str, list[KeptImage]]) -> int:
    """Writes empty YOLO .txt label files for all kept train_empty and val_empty images."""
    count = 0
    for split in ("train", "val"):
        for rec in kept_by_split[split]:
            if not rec.is_positive:
                rec.output_label_path.write_text("", encoding="utf-8")
                count += 1
    return count


def format_yolo_lines(detections: list[DetectionBox]) -> str:
    if not detections:
        return ""
    lines = [
        f"{det.class_id} {det.xc:.6f} {det.yc:.6f} {det.w:.6f} {det.h:.6f}"
        for det in detections
    ]
    return "\n".join(lines) + "\n"


def run_prelabeling(
    kept_by_split: dict[str, list[KeptImage]],
    weights_path: Path,
    oiv7_name_map: dict[str, int] | None = None,
    imgsz: int = 640,
    conf: float = 0.25,
    iou: float = 0.55,
    easy_conf: float = 0.65,
    progress_every: int = 50,
) -> tuple[list[KeptImage], list[KeptImage]]:
    """
    Runs yolov8m-oiv7.pt on kept train_pos & val_pos images, saves YOLO .txt labels,
    and partitions positives into easy_single vs hard_review.
    """
    from ultralytics import YOLO

    positives = [
        rec
        for split in ("val", "train")
        for rec in kept_by_split[split]
        if rec.is_positive
    ]
    total_pos = len(positives)
    if total_pos == 0:
        return [], []

    weights_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"[Prelabel] Loading weights: {weights_path}", flush=True)
    model = YOLO(str(weights_path))
    oiv_to_target = build_oiv7_class_mapping(model.names, name_to_target=oiv7_name_map)
    filter_oiv_ids = sorted(oiv_to_target.keys())
    mapped_desc = ", ".join(
        f"{model.names[oid]}({oid})->{TARGET_CLASS_NAMES[tid]}({tid})"
        for oid, tid in sorted(oiv_to_target.items(), key=lambda kv: kv[1])
    )
    print(f"[Prelabel] OIV7 mapping: {mapped_desc}", flush=True)
    print(
        f"[Prelabel] Starting inference on {total_pos} positive image(s) "
        f"(imgsz={imgsz}, conf={conf}, iou={iou}, device=cpu)...",
        flush=True,
    )

    easy_single: list[KeptImage] = []
    hard_review: list[KeptImage] = []
    t_start = time.perf_counter()

    for idx, rec in enumerate(positives, start=1):
        results = model.predict(
            source=str(rec.output_image_path),
            imgsz=imgsz,
            conf=conf,
            iou=iou,
            classes=filter_oiv_ids,
            device="cpu",
            verbose=False,
        )

        detections: list[DetectionBox] = []
        boxes = results[0].boxes if results else None
        if boxes is not None and len(boxes) > 0:
            xyxyn_arr = boxes.xyxyn.cpu().numpy()
            cls_arr = boxes.cls.cpu().numpy().astype(int)
            conf_arr = boxes.conf.cpu().numpy().astype(float)

            for xyxyn, raw_cls, score in zip(xyxyn_arr, cls_arr, conf_arr, strict=True):
                if raw_cls not in oiv_to_target:
                    continue
                x1 = float(np.clip(xyxyn[0], 0.0, 1.0))
                y1 = float(np.clip(xyxyn[1], 0.0, 1.0))
                x2 = float(np.clip(xyxyn[2], 0.0, 1.0))
                y2 = float(np.clip(xyxyn[3], 0.0, 1.0))
                bw = x2 - x1
                bh = y2 - y1
                if bw <= 1e-6 or bh <= 1e-6:
                    continue
                xc = (x1 + x2) / 2.0
                yc = (y1 + y2) / 2.0
                detections.append(
                    DetectionBox(
                        class_id=oiv_to_target[raw_cls],
                        xc=xc,
                        yc=yc,
                        w=bw,
                        h=bh,
                        conf=float(score),
                    )
                )

        rec.detections = detections
        rec.output_label_path.write_text(format_yolo_lines(detections), encoding="utf-8")

        bucket, reasons = classify_prelabel_bucket(detections, easy_conf=easy_conf)
        rec.review_bucket = bucket
        rec.review_reasons = reasons
        if bucket == "easy_single":
            easy_single.append(rec)
        else:
            hard_review.append(rec)

        if idx % progress_every == 0 or idx == total_pos:
            elapsed = time.perf_counter() - t_start
            avg_s = elapsed / idx
            eta_s = avg_s * (total_pos - idx)
            print(
                f"  [Prelabel] {idx}/{total_pos} done | elapsed={elapsed:.1f}s | "
                f"avg={avg_s:.2f}s/img | ETA={eta_s:.0f}s | "
                f"easy_single={len(easy_single)}, hard_review={len(hard_review)}",
                flush=True,
            )

    return easy_single, hard_review


def render_contact_sheets(
    records: list[KeptImage],
    output_dir: Path,
    prefix: str,
    rows: int = 5,
    cols: int = 5,
    tile_w: int = 360,
    tile_h: int = 270,
    header_h: int = 28,
) -> list[Path]:
    """Renders 5x5 contact sheets with letterboxed images and drawn bounding boxes."""
    if not records:
        return []

    output_dir.mkdir(parents=True, exist_ok=True)
    per_sheet = rows * cols
    num_sheets = math.ceil(len(records) / per_sheet)
    saved_paths: list[Path] = []

    for sheet_idx in range(num_sheets):
        chunk = records[sheet_idx * per_sheet : (sheet_idx + 1) * per_sheet]
        canvas_h = rows * (tile_h + header_h)
        canvas_w = cols * tile_w
        canvas = np.full((canvas_h, canvas_w, 3), 24, dtype=np.uint8)

        for idx, rec in enumerate(chunk):
            tile = np.full((tile_h + header_h, tile_w, 3), 36, dtype=np.uint8)
            img = cv2.imread(str(rec.output_image_path))
            if img is not None:
                ih, iw = img.shape[:2]
                scale = min(tile_w / iw, tile_h / ih)
                nw = max(1, round(iw * scale))
                nh = max(1, round(ih * scale))
                resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)

                x_pad = (tile_w - nw) // 2
                y_pad = (tile_h - nh) // 2
                panel = np.full((tile_h, tile_w, 3), 18, dtype=np.uint8)
                panel[y_pad : y_pad + nh, x_pad : x_pad + nw] = resized

                for det in rec.detections:
                    bx1 = x_pad + int((det.xc - det.w / 2.0) * nw)
                    by1 = y_pad + int((det.yc - det.h / 2.0) * nh)
                    bx2 = x_pad + int((det.xc + det.w / 2.0) * nw)
                    by2 = y_pad + int((det.yc + det.h / 2.0) * nh)
                    bx1 = max(0, min(tile_w - 1, bx1))
                    by1 = max(0, min(tile_h - 1, by1))
                    bx2 = max(0, min(tile_w - 1, bx2))
                    by2 = max(0, min(tile_h - 1, by2))

                    color = CLASS_COLORS_BGR.get(det.class_id, (255, 255, 255))
                    cv2.rectangle(panel, (bx1, by1), (bx2, by2), color, 2)

                    cls_name = TARGET_CLASS_NAMES.get(det.class_id, f"c{det.class_id}")
                    label = f"{cls_name} {det.conf:.2f}"
                    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
                    ty = max(th + 5, by1)
                    cv2.rectangle(panel, (bx1, ty - th - 5), (min(tile_w - 1, bx1 + tw + 6), ty), color, -1)
                    text_color = (15, 15, 15) if det.class_id == 1 else (255, 255, 255)
                    cv2.putText(
                        panel,
                        label,
                        (bx1 + 3, ty - 3),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.45,
                        text_color,
                        1,
                        cv2.LINE_AA,
                    )

                tile[header_h:, :] = panel

            n_boxes = len(rec.detections)
            tag_color = (90, 90, 255) if n_boxes == 0 else (230, 230, 230)
            short_name = rec.output_image_path.stem
            header_text = f"{short_name} | {n_boxes}b"
            if rec.review_bucket == "hard_review" and rec.review_reasons:
                header_text += f" ({rec.review_reasons[0]})"
            cv2.putText(
                tile,
                header_text[:44],
                (6, 19),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.44,
                tag_color,
                1,
                cv2.LINE_AA,
            )

            # Subtle border around each tile
            cv2.rectangle(tile, (0, 0), (tile_w - 1, tile_h + header_h - 1), (65, 65, 65), 1)

            r, c = divmod(idx, cols)
            y_off = r * (tile_h + header_h)
            x_off = c * tile_w
            canvas[y_off : y_off + tile_h + header_h, x_off : x_off + tile_w] = tile

        out_path = output_dir / f"{prefix}_sheet_{sheet_idx + 1:03d}.jpg"
        cv2.imwrite(str(out_path), canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
        saved_paths.append(out_path)

    return saved_paths


def write_data_yaml(out_dir: Path) -> Path:
    yaml_path = out_dir / "data.yaml"
    rel_out = out_dir.as_posix()
    content = (
        f"path: {rel_out}\n"
        "train: train/images\n"
        "val: val/images\n"
        "nc: 4\n"
        "names:\n"
        "  0: apple\n"
        "  1: banana\n"
        "  2: pear\n"
        "  3: orange\n"
    )
    yaml_path.write_text(content, encoding="utf-8")
    return yaml_path


def write_review_artifacts(
    review_dir: Path,
    kept_by_split: dict[str, list[KeptImage]],
    dropped: list[DroppedRecord],
    raw_counts: dict[str, int],
    easy_single: list[KeptImage],
    hard_review: list[KeptImage],
    sheet_rows: int = 5,
    sheet_cols: int = 5,
) -> dict[str, Any]:
    if review_dir.exists():
        shutil.rmtree(review_dir)
    review_dir.mkdir(parents=True, exist_ok=True)

    # 1. Plain path lists for easy_single and hard_review
    (review_dir / "easy_single.txt").write_text(
        "\n".join(r.output_image_path.as_posix() for r in easy_single) + ("\n" if easy_single else ""),
        encoding="utf-8",
    )
    (review_dir / "hard_review.txt").write_text(
        "\n".join(r.output_image_path.as_posix() for r in hard_review) + ("\n" if hard_review else ""),
        encoding="utf-8",
    )

    # 2. Detailed prelabel CSV manifest
    all_positives = easy_single + hard_review
    with (review_dir / "prelabel_review.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "split",
                "source_group",
                "filename",
                "image_path",
                "label_path",
                "bucket",
                "num_boxes",
                "classes",
                "min_conf",
                "max_conf",
                "reasons",
            ],
        )
        writer.writeheader()
        for rec in sorted(all_positives, key=lambda r: (r.split, r.output_image_path.name)):
            confs = [d.conf for d in rec.detections]
            cls_names = [TARGET_CLASS_NAMES[d.class_id] for d in rec.detections]
            writer.writerow(
                {
                    "split": rec.split,
                    "source_group": rec.source_group,
                    "filename": rec.output_image_path.name,
                    "image_path": rec.output_image_path.as_posix(),
                    "label_path": rec.output_label_path.as_posix(),
                    "bucket": rec.review_bucket or "",
                    "num_boxes": len(rec.detections),
                    "classes": ";".join(cls_names),
                    "min_conf": f"{min(confs):.4f}" if confs else "",
                    "max_conf": f"{max(confs):.4f}" if confs else "",
                    "reasons": ";".join(rec.review_reasons),
                }
            )

    # 3. Render 5x5 contact sheets
    easy_sheets = render_contact_sheets(
        easy_single, review_dir, prefix="easy_single", rows=sheet_rows, cols=sheet_cols
    )
    hard_sheets = render_contact_sheets(
        hard_review, review_dir, prefix="hard_review", rows=sheet_rows, cols=sheet_cols
    )

    # 4. Deduplication & summary JSON report
    kept_group_counts = Counter(
        rec.source_group for recs in kept_by_split.values() for rec in recs
    )
    drop_reason_counts = Counter(d.reason for d in dropped)
    train_val_overlaps = [
        {
            "source_path": d.source_path,
            "source_group": d.source_group,
            "reason": d.reason,
            "matched_val": d.matched_with,
            "hamming_distance": d.hamming_distance,
        }
        for d in dropped
        if "train_val_overlap" in d.reason
    ]

    class_box_counts: dict[str, dict[str, int]] = {}
    for split in ("train", "val"):
        c = Counter(d.class_id for r in kept_by_split[split] for d in r.detections)
        class_box_counts[split] = {TARGET_CLASS_NAMES[cid]: c.get(cid, 0) for cid in sorted(TARGET_CLASS_NAMES)}

    summary = {
        "raw_image_counts": raw_counts,
        "kept_by_group": {
            "train_pos": kept_group_counts.get("train_pos", 0),
            "train_empty": kept_group_counts.get("train_empty", 0),
            "val_pos": kept_group_counts.get("val_pos", 0),
            "val_empty": kept_group_counts.get("val_empty", 0),
        },
        "kept_by_split": {
            "train": len(kept_by_split["train"]),
            "val": len(kept_by_split["val"]),
            "total": len(kept_by_split["train"]) + len(kept_by_split["val"]),
        },
        "dropped_counts": dict(drop_reason_counts),
        "train_val_overlaps_removed_from_train": train_val_overlaps,
        "prelabel_buckets": {
            "easy_single": len(easy_single),
            "hard_review": len(hard_review),
            "easy_single_by_split": dict(Counter(r.split for r in easy_single)),
            "hard_review_by_split": dict(Counter(r.split for r in hard_review)),
            "hard_review_reasons": dict(Counter(reason for r in hard_review for reason in r.review_reasons)),
        },
        "prelabel_boxes_by_split": class_box_counts,
        "contact_sheets": {
            "easy_single": [p.as_posix() for p in easy_sheets],
            "hard_review": [p.as_posix() for p in hard_sheets],
        },
        "dropped_records": [
            {
                "split": d.split,
                "source_group": d.source_group,
                "source_path": d.source_path,
                "reason": d.reason,
                "matched_with": d.matched_with,
                "hamming_distance": d.hamming_distance,
                "detail": d.detail,
            }
            for d in dropped
        ],
    }

    (review_dir / "summary_report.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return summary


def print_final_report(summary: dict[str, Any], data_yaml_path: Path, review_dir: Path) -> None:
    print("\n" + "=" * 68)
    print("PREPARE & PRELABEL SUMMARY")
    print("=" * 68)
    raw_c = summary["raw_image_counts"]
    kept_g = summary["kept_by_group"]
    kept_s = summary["kept_by_split"]
    print(
        f"train: {kept_s['train']} kept "
        f"(train_pos: {kept_g['train_pos']}/{raw_c.get('train_pos', 0)}, "
        f"train_empty: {kept_g['train_empty']}/{raw_c.get('train_empty', 0)})"
    )
    print(
        f"val  : {kept_s['val']} kept "
        f"(val_pos: {kept_g['val_pos']}/{raw_c.get('val_pos', 0)}, "
        f"val_empty: {kept_g['val_empty']}/{raw_c.get('val_empty', 0)})"
    )
    print(f"TOTAL: {kept_s['total']} images kept")

    if summary["dropped_counts"]:
        print("\nDeduplication / Skipped breakdown:")
        for reason, cnt in sorted(summary["dropped_counts"].items()):
            print(f"  - {reason}: {cnt}")

    overlaps = summary["train_val_overlaps_removed_from_train"]
    print(f"\nCross-split train/val duplicates removed from train: {len(overlaps)}")
    for ov in overlaps:
        print(
            f"  - {ov['source_path']} ({ov['reason']}, dist={ov['hamming_distance']}, "
            f"matched val/{ov['matched_val']})"
        )

    buckets = summary["prelabel_buckets"]
    print(
        f"\nPrelabel routing: easy_single={buckets['easy_single']} "
        f"({buckets['easy_single_by_split']}) | "
        f"hard_review={buckets['hard_review']} ({buckets['hard_review_by_split']})"
    )
    print("Prelabel boxes by split:")
    for split in ("train", "val"):
        counts = summary["prelabel_boxes_by_split"][split]
        parts = ", ".join(f"{k}={v}" for k, v in counts.items())
        print(f"  - {split}: {parts}")

    print(
        f"\nContact sheets (5x5): easy_single={len(summary['contact_sheets']['easy_single'])}, "
        f"hard_review={len(summary['contact_sheets']['hard_review'])}"
    )
    print(f"data.yaml : {data_yaml_path}")
    print(f"review dir: {review_dir}")
    print("=" * 68, flush=True)


def parse_args() -> argparse.Namespace:
    pre_parser = argparse.ArgumentParser(add_help=False)
    pre_parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH)
    known, _ = pre_parser.parse_known_args()
    cfg = load_pipeline_config(known.config)

    paths_cfg = cfg.get("paths", {})
    norm_cfg = cfg.get("normalize", {})
    dedup_cfg = cfg.get("dedup", {})
    pre_cfg = cfg.get("prelabel", {})

    parser = argparse.ArgumentParser(
        description="Normalize raw own photos (HEIC/JPG), deduplicate (MD5 + dHash<=4), and prelabel with yolov8m-oiv7."
    )
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH, help="YAML config path")
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=Path(paths_cfg.get("raw_dir", "data/raw_own")),
        help="Raw input directory with train_pos, train_empty, val_pos, val_empty",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(paths_cfg.get("out_dir", "data/own_work")),
        help="Output YOLO dataset directory",
    )
    parser.add_argument(
        "--review-dir",
        type=Path,
        default=Path(paths_cfg.get("review_dir", "runs/prelabel_review")),
        help="Directory for prelabel review lists, reports, and 5x5 contact sheets",
    )
    parser.add_argument(
        "--weights",
        type=Path,
        default=Path(paths_cfg.get("weights", "models/yolov8m-oiv7.pt")),
        help="Path to yolov8m-oiv7.pt weights",
    )
    parser.add_argument("--max-side", type=int, default=int(norm_cfg.get("max_side", 1280)))
    parser.add_argument("--jpeg-quality", type=int, default=int(norm_cfg.get("jpeg_quality", 92)))
    parser.add_argument("--dhash-size", type=int, default=int(dedup_cfg.get("dhash_size", 8)))
    parser.add_argument("--dhash-threshold", type=int, default=int(dedup_cfg.get("dhash_threshold", 4)))
    parser.add_argument("--imgsz", type=int, default=int(pre_cfg.get("imgsz", 640)))
    parser.add_argument("--conf", type=float, default=float(pre_cfg.get("conf", 0.25)))
    parser.add_argument("--iou", type=float, default=float(pre_cfg.get("iou", 0.55)))
    parser.add_argument("--easy-conf", type=float, default=float(pre_cfg.get("easy_conf", 0.65)))
    parser.add_argument("--progress-every", type=int, default=int(pre_cfg.get("progress_every", 50)))
    parser.add_argument("--sheet-rows", type=int, default=int(pre_cfg.get("contact_sheet_rows", 5)))
    parser.add_argument("--sheet-cols", type=int, default=int(pre_cfg.get("contact_sheet_cols", 5)))
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    cfg = load_pipeline_config(args.config)
    oiv7_name_map = cfg.get("oiv7_class_map", DEFAULT_OIV7_MAP)

    kept_by_split, dropped, raw_counts = prepare_and_deduplicate(
        raw_dir=args.raw_dir,
        out_dir=args.out_dir,
        max_side=args.max_side,
        jpeg_quality=args.jpeg_quality,
        dhash_size=args.dhash_size,
        dhash_threshold=args.dhash_threshold,
    )
    empty_count = write_empty_labels(kept_by_split)
    print(f"[Labels] Created {empty_count} empty .txt label file(s).", flush=True)

    easy_single, hard_review = run_prelabeling(
        kept_by_split=kept_by_split,
        weights_path=args.weights,
        oiv7_name_map=oiv7_name_map,
        imgsz=args.imgsz,
        conf=args.conf,
        iou=args.iou,
        easy_conf=args.easy_conf,
        progress_every=args.progress_every,
    )

    data_yaml_path = write_data_yaml(args.out_dir)
    summary = write_review_artifacts(
        review_dir=args.review_dir,
        kept_by_split=kept_by_split,
        dropped=dropped,
        raw_counts=raw_counts,
        easy_single=easy_single,
        hard_review=hard_review,
        sheet_rows=args.sheet_rows,
        sheet_cols=args.sheet_cols,
    )
    print_final_report(summary, data_yaml_path, args.review_dir)


if __name__ == "__main__":
    main()
