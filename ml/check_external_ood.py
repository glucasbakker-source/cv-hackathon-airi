"""Download a zero-leakage external OOD fruit eval set and run ONNX inference."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import random
import re
import shutil
import sys
import tempfile
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from statistics import mean
from time import perf_counter
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import urlopen

import yaml
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml import download_open_pool as open_pool
from ml.onnx_input import onnx_imgsz

SEED = 42
CLASSES = ("apple", "banana", "pear", "orange")
CLASS_SHORT = ("app", "ban", "pea", "ora")
CLASS_COLORS = (
    (230, 55, 75),    # apple: red
    (245, 200, 30),   # banana: yellow
    (55, 195, 110),   # pear: green
    (255, 130, 25),   # orange: orange
)
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}

LVIS_VAL_URL = "https://dl.fbaipublicfiles.com/LVIS/lvis_v1_val.json.zip"
COCO_BUCKET = "https://s3.amazonaws.com/images.cocodataset.org"
LVIS_TARGETS = {12: 0, 45: 1, 776: 2, 735: 3}

MIN_SHORT_SIDE = 320
MIN_LONG_SIDE = 480
MAX_ASPECT_RATIO = 2.2

# Local directories whose image content (SHA-256 & MD5) must NEVER overlap with OOD eval.
PROTECTED_DIRS = (
    "data/own_train",
    "data/own_val",
    "data/open_pool",
    "data/lvis_pool",
    "data/lvis_exp3_pool",
    "data/relabel_batch_22",
    "data/relabel_batch_exp5_30",
    "data/hard_neg_exp4",
    "data/hard_neg_exp5",
    "data/empty_holdout_100",
    "data/own_work",
    "data/ood_sanity",
)


class InvalidCandidateImage(OSError):
    """Raised when a downloaded image fails format, resolution, or leakage checks."""


@dataclass(frozen=True)
class OODCandidate:
    source: str
    split: str
    image_id: str
    url: str
    classes: frozenset[int]
    box_counts: tuple[int, int, int, int]
    is_group: bool
    is_banana_bunch: bool
    max_target_area: float
    tier: int  # 1 = strictly outside open_pool load_candidates, 2 = LVIS val fallback

    @property
    def is_multi_fruit(self) -> bool:
        return (
            len(self.classes) >= 2
            or sum(self.box_counts) >= 2
            or self.is_group
            or self.is_banana_bunch
        )

    @property
    def scene_tags(self) -> list[str]:
        tags: list[str] = []
        if self.is_banana_bunch:
            tags.append("bunch")
        if len(self.classes) >= 2:
            tags.append("multi_class")
        if self.is_group:
            tags.append("group")
        if sum(self.box_counts) >= 2:
            tags.append(f"boxes:{sum(self.box_counts)}")
        if not tags:
            tags.append("single")
        return tags


def resolve_repo_path(path_value: str | Path) -> Path:
    path = Path(path_value)
    return path if path.is_absolute() else (ROOT / path)


def file_digests(path: Path) -> tuple[str, str]:
    sha256 = hashlib.sha256()
    md5 = hashlib.md5()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            sha256.update(chunk)
            md5.update(chunk)
    return sha256.hexdigest(), md5.hexdigest()


def download_file(url: str, destination: Path, timeout: int = 30) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
            temporary = Path(handle.name)
        try:
            with urlopen(url, timeout=timeout) as response, temporary.open("wb") as output:
                shutil.copyfileobj(response, output)
                content_length = response.headers.get("Content-Length")
            if content_length and temporary.stat().st_size != int(content_length):
                raise OSError("incomplete download")
            temporary.replace(destination)
            return
        except OSError as error:
            if attempt == 2 or (isinstance(error, HTTPError) and error.code in (403, 404)):
                raise
        finally:
            temporary.unlink(missing_ok=True)


def load_lvis_exp2_ids(path: Path) -> set[str]:
    if not path.is_file():
        return set()
    ids: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        token = line.strip()
        if not token or token.startswith("#"):
            continue
        ids.add(token)
        if token.isdigit():
            ids.add(f"{int(token):012d}")
            ids.add(str(int(token)))
    return ids


def load_exp3_excluded_ids(path: Path) -> set[str]:
    if not path.is_file():
        return set()
    cfg = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    ids: set[str] = set()
    for stem in cfg.get("excluded_training_stems", ()):
        stem_str = str(stem).strip()
        if not stem_str:
            continue
        ids.add(stem_str)
        if "_" in stem_str:
            tail = stem_str.split("_", 1)[1]
            ids.add(tail)
            if tail.isdigit():
                ids.add(str(int(tail)))
    return ids


def collect_open_pool_disk_ids(pool_dir: Path) -> set[str]:
    ids: set[str] = set()
    if not pool_dir.is_dir():
        return ids
    for path in pool_dir.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in IMAGE_EXTS:
            continue
        match = re.search(r"([a-f0-9]{16})", path.stem.lower())
        if match:
            ids.add(match.group(1))
    return ids


def collect_protected_hashes(exclude_dir: Path | None = None) -> tuple[set[str], set[str], dict[str, int]]:
    sha_set: set[str] = set()
    md5_set: set[str] = set()
    scanned_counts: dict[str, int] = {}
    exclude_resolved = exclude_dir.resolve() if exclude_dir is not None else None
    for rel_dir in PROTECTED_DIRS:
        directory = ROOT / rel_dir
        if not directory.is_dir():
            continue
        count = 0
        for path in sorted(directory.rglob("*")):
            if not path.is_file() or path.suffix.lower() not in IMAGE_EXTS:
                continue
            if exclude_resolved is not None and path.resolve().is_relative_to(exclude_resolved):
                continue
            sha, md5 = file_digests(path)
            sha_set.add(sha)
            md5_set.add(md5)
            count += 1
        scanned_counts[rel_dir] = count
    return sha_set, md5_set, scanned_counts


def load_oiv7_ood_candidates(
    cache_dir: Path,
    excluded_ids: set[str],
) -> tuple[list[OODCandidate], int]:
    """Load OIV7 val/test real fruit candidates strictly outside download_open_pool."""
    csv_paths: list[tuple[str, Path]] = []
    for split in open_pool.SPLITS:
        csv_path = cache_dir / f"{split}-annotations-bbox.csv"
        if not csv_path.is_file():
            print(f"[INFO] Downloading Open Images V7 {split} bbox annotations...", flush=True)
            download_file(open_pool.BOXES_URL.format(split=split), csv_path, timeout=60)
        csv_paths.append((split, csv_path))

    # Exclude EVERY image_id that download_open_pool.py could possibly consider eligible,
    # guaranteeing 0% overlap even when data/open_pool is not present on this laptop.
    open_pool_eligible_ids: set[str] = set()
    for split, csv_path in csv_paths:
        for sample in open_pool.load_candidates(split, csv_path):
            open_pool_eligible_ids.add(sample.image_id)

    all_excluded = excluded_ids | open_pool_eligible_ids
    candidates: list[OODCandidate] = []

    for split, csv_path in csv_paths:
        relevant: dict[str, list[dict[str, str]]] = defaultdict(list)
        with csv_path.open(newline="", encoding="utf-8-sig") as handle:
            for row in csv.DictReader(handle):
                mid = row["LabelName"]
                if mid in open_pool.TARGETS or mid == open_pool.FRUIT:
                    relevant[row["ImageID"]].append(row)

        for image_id, rows in relevant.items():
            if image_id in all_excluded:
                continue
            if re.fullmatch(r"[a-f0-9]{16}", image_id) is None:
                continue

            target_rows = [row for row in rows if row["LabelName"] in open_pool.TARGETS]
            if not target_rows:
                continue

            # Strictly real photos: reject drawings, paintings, icons, cartoons.
            if any(row.get("IsDepiction") == "1" for row in rows):
                continue

            # Avoid extremely crowded supermarket aisles (> 25 boxes) that are unreadable in a preview.
            if len(target_rows) > 25:
                continue

            counts = [0, 0, 0, 0]
            max_area = 0.0
            has_group = any(row.get("IsGroupOf") == "1" for row in rows)
            banana_rows = []
            valid_geometry = True

            for row in target_rows:
                x1 = float(row["XMin"])
                x2 = float(row["XMax"])
                y1 = float(row["YMin"])
                y2 = float(row["YMax"])
                w, h = x2 - x1, y2 - y1
                if not (0.0 <= x1 < x2 <= 1.0 and 0.0 <= y1 < y2 <= 1.0 and w > 0 and h > 0):
                    valid_geometry = False
                    break
                area = w * h
                max_area = max(max_area, area)
                cls_id = open_pool.TARGETS[row["LabelName"]]
                counts[cls_id] += 1
                if cls_id == 1:
                    banana_rows.append((row, w, h, area))

            if not valid_geometry or max_area < 0.02:
                continue

            is_banana_bunch = False
            if banana_rows:
                if any(row.get("IsGroupOf") == "1" for row, _, _, _ in banana_rows) or len(
                    banana_rows
                ) >= 2:
                    is_banana_bunch = True
                else:
                    _, bw, bh, b_area = banana_rows[0]
                    if b_area > 0.22 and 0.65 < (bw / bh) < 1.55:
                        is_banana_bunch = True

            classes = frozenset(idx for idx, count in enumerate(counts) if count > 0)
            candidates.append(
                OODCandidate(
                    source="openimages_v7",
                    split=split,
                    image_id=image_id,
                    url=open_pool.JPEG_URL.format(split=split, image_id=image_id),
                    classes=classes,
                    box_counts=(counts[0], counts[1], counts[2], counts[3]),
                    is_group=has_group,
                    is_banana_bunch=is_banana_bunch,
                    max_target_area=max_area,
                    tier=1,
                )
            )

    return candidates, len(open_pool_eligible_ids)


def load_lvis_val_fallback_candidates(
    cache_dir: Path,
    excluded_ids: set[str],
    needed_classes: set[int],
) -> list[OODCandidate]:
    """Fallback candidates from LVIS v1 val strictly excluding lvis_exp2_images.txt."""
    if not needed_classes:
        return []
    archive = cache_dir / "lvis_v1_val.json.zip"
    if not archive.is_file():
        print("[INFO] Downloading LVIS v1 val annotations for fallback classes...", flush=True)
        download_file(LVIS_VAL_URL, archive, timeout=60)

    with zipfile.ZipFile(archive) as zipped, zipped.open("lvis_v1_val.json") as raw:
        data = json.load(io.TextIOWrapper(raw, encoding="utf-8"))

    images_by_id = {img["id"]: img for img in data["images"]}
    anns_by_image: dict[int, list[dict]] = defaultdict(list)
    for ann in data["annotations"]:
        if ann["category_id"] in LVIS_TARGETS:
            anns_by_image[ann["image_id"]].append(ann)

    candidates: list[OODCandidate] = []
    for image_id, anns in anns_by_image.items():
        id_12 = f"{image_id:012d}"
        if id_12 in excluded_ids or str(image_id) in excluded_ids:
            continue
        image = images_by_id.get(image_id)
        if not image:
            continue
        width, height = image["width"], image["height"]
        if min(width, height) < MIN_SHORT_SIDE or max(width, height) < MIN_LONG_SIDE:
            continue
        if max(width, height) / min(width, height) > MAX_ASPECT_RATIO:
            continue

        counts = [0, 0, 0, 0]
        max_area = 0.0
        for ann in anns:
            cls_id = LVIS_TARGETS[ann["category_id"]]
            _, _, bw, bh = ann["bbox"]
            area = (bw * bh) / max(width * height, 1)
            max_area = max(max_area, area)
            counts[cls_id] += 1

        classes = frozenset(idx for idx, count in enumerate(counts) if count > 0)
        if not (classes & needed_classes) or max_area < 0.02:
            continue

        parsed_url = urlsplit(image["coco_url"])
        if parsed_url.netloc != "images.cocodataset.org":
            continue
        url = COCO_BUCKET + parsed_url.path

        candidates.append(
            OODCandidate(
                source="lvis_val",
                split="val",
                image_id=id_12,
                url=url,
                classes=classes,
                box_counts=(counts[0], counts[1], counts[2], counts[3]),
                is_group=sum(counts) >= 3,
                is_banana_bunch=(counts[1] >= 2),
                max_target_area=max_area,
                tier=2,
            )
        )
    return candidates


def rank_class_candidates(
    candidates: list[OODCandidate],
    class_id: int,
    seed: int,
) -> list[OODCandidate]:
    """Deterministically rank candidates to mix multi-fruit/bunch scenes and cleaner shots."""
    rng = random.Random(seed + class_id * 97)
    pool = [c for c in candidates if class_id in c.classes]
    pool.sort(key=lambda c: (c.tier, c.source, c.split, c.image_id))
    rng.shuffle(pool)

    # Split into rich multi-fruit/bunch bucket vs. cleaner/moderate bucket and interleave.
    rich: list[OODCandidate] = []
    moderate: list[OODCandidate] = []
    for c in pool:
        if class_id == 1:
            is_rich = c.is_banana_bunch or len(c.classes) >= 2
        else:
            is_rich = len(c.classes) >= 2 or c.box_counts[class_id] >= 2
        if is_rich:
            rich.append(c)
        else:
            moderate.append(c)

    # Prefer tier 1 (OIV7 non-open_pool) before tier 2 (LVIS val fallback) within each bucket.
    rich.sort(key=lambda c: (c.tier, -(len(c.classes) >= 2), -int(c.is_banana_bunch)))
    moderate.sort(key=lambda c: c.tier)

    interleaved: list[OODCandidate] = []
    max_len = max(len(rich), len(moderate))
    for i in range(max_len):
        if i < len(rich):
            interleaved.append(rich[i])
        if i < len(moderate):
            interleaved.append(moderate[i])
    return interleaved


def validate_and_inspect_image(
    path: Path,
    protected_sha: set[str],
    protected_md5: set[str],
) -> tuple[str, str, int, int]:
    try:
        with Image.open(path) as raw:
            if raw.format not in {"JPEG", "PNG", "WEBP"}:
                raise InvalidCandidateImage(f"unsupported format {raw.format}")
            img = ImageOps.exif_transpose(raw).convert("RGB")
            width, height = img.size
    except InvalidCandidateImage:
        raise
    except OSError as error:
        raise InvalidCandidateImage(f"unreadable image: {error}") from error

    if min(width, height) < MIN_SHORT_SIDE or max(width, height) < MIN_LONG_SIDE:
        raise InvalidCandidateImage(f"resolution too small: {width}x{height}")
    if max(width, height) / min(width, height) > MAX_ASPECT_RATIO:
        raise InvalidCandidateImage(f"extreme aspect ratio: {width}x{height}")

    sha, md5 = file_digests(path)
    if sha in protected_sha or md5 in protected_md5:
        raise InvalidCandidateImage("hash overlaps with protected train/val/eval pool")
    return sha, md5, width, height


def fetch_candidate(
    candidate: OODCandidate,
    tmp_dir: Path,
    protected_sha: set[str],
    protected_md5: set[str],
) -> tuple[OODCandidate, Path, str, str, int, int]:
    tmp_path = tmp_dir / f"{candidate.source}_{candidate.split}_{candidate.image_id}.jpg"
    download_file(candidate.url, tmp_path, timeout=30)
    sha, md5, width, height = validate_and_inspect_image(tmp_path, protected_sha, protected_md5)
    return candidate, tmp_path, sha, md5, width, height


def prepare_ood_dataset(
    out_dir: Path,
    per_class: int,
    workers: int,
    redownload: bool,
) -> dict:
    images_dir = out_dir / "images"
    cache_dir = out_dir / "_cache"
    manifest_path = out_dir / "manifest.json"

    if not redownload and manifest_path.is_file() and images_dir.is_dir():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        entries = manifest.get("images", [])
        if entries and all((images_dir / item["file_name"]).is_file() for item in entries):
            print(
                f"[INFO] Reusing existing OOD set ({len(entries)} images) from "
                f"{images_dir.relative_to(ROOT)}",
                flush=True,
            )
            return manifest

    print("[INFO] Hashing protected local pools for 0% SHA-256/MD5 overlap...", flush=True)
    protected_sha, protected_md5, scanned_dirs = collect_protected_hashes(exclude_dir=out_dir)
    lvis_exp2_ids = load_lvis_exp2_ids(ROOT / "configs" / "lvis_exp2_images.txt")
    exp3_excluded_ids = load_exp3_excluded_ids(ROOT / "configs" / "exp3.yaml")
    open_pool_disk_ids = collect_open_pool_disk_ids(ROOT / "data" / "open_pool")
    excluded_ids = lvis_exp2_ids | exp3_excluded_ids | open_pool_disk_ids

    cache_dir.mkdir(parents=True, exist_ok=True)
    oiv7_candidates, open_pool_eligible_count = load_oiv7_ood_candidates(cache_dir, excluded_ids)
    oiv7_by_class = Counter(cls_id for c in oiv7_candidates for cls_id in c.classes)
    print(
        "[INFO] Eligible OIV7 val/test OOD candidates (strictly outside download_open_pool): "
        + ", ".join(f"{CLASSES[i]}={oiv7_by_class[i]}" for i in range(len(CLASSES))),
        flush=True,
    )

    needed_fallback = {i for i in range(len(CLASSES)) if oiv7_by_class[i] < per_class * 2}
    all_candidates = list(oiv7_candidates)
    if needed_fallback:
        lvis_fallback = load_lvis_val_fallback_candidates(cache_dir, excluded_ids, needed_fallback)
        all_candidates.extend(lvis_fallback)
        fb_counts = Counter(cls_id for c in lvis_fallback for cls_id in c.classes)
        print(
            "[INFO] Added LVIS val fallback candidates: "
            + ", ".join(f"{CLASSES[i]}={fb_counts[i]}" for i in sorted(needed_fallback)),
            flush=True,
        )

    ranked_by_class = {
        cls_id: rank_class_candidates(all_candidates, cls_id, SEED)
        for cls_id in range(len(CLASSES))
    }

    if images_dir.exists():
        shutil.rmtree(images_dir)
    images_dir.mkdir(parents=True, exist_ok=True)

    # Pick rarest class first (pear -> banana -> orange -> apple) so multi-class images help rare slots.
    class_order = (2, 1, 3, 0)
    selected_records: list[tuple[int, OODCandidate, Path, str, str, int, int]] = []
    used_ids: set[str] = set()
    used_sha = set(protected_sha)
    used_md5 = set(protected_md5)
    cursors = {cls_id: 0 for cls_id in range(len(CLASSES))}
    picked_per_class = Counter()

    with tempfile.TemporaryDirectory(dir=out_dir) as tmp_str, ThreadPoolExecutor(
        max_workers=workers
    ) as executor:
        tmp_dir = Path(tmp_str)
        for cls_id in class_order:
            pool = ranked_by_class[cls_id]
            while picked_per_class[cls_id] < per_class and cursors[cls_id] < len(pool):
                need = per_class - picked_per_class[cls_id]
                batch_size = min(max(need * 2, 6), len(pool) - cursors[cls_id])
                batch: list[OODCandidate] = []
                while len(batch) < batch_size and cursors[cls_id] < len(pool):
                    cand = pool[cursors[cls_id]]
                    cursors[cls_id] += 1
                    if cand.image_id in used_ids:
                        continue
                    used_ids.add(cand.image_id)
                    batch.append(cand)
                if not batch:
                    break

                jobs = [
                    executor.submit(fetch_candidate, cand, tmp_dir, protected_sha, protected_md5)
                    for cand in batch
                ]
                for cand, job in zip(batch, jobs, strict=True):
                    if picked_per_class[cls_id] >= per_class:
                        break
                    try:
                        _, tmp_path, sha, md5, width, height = job.result()
                    except OSError as error:
                        print(f"[SKIP] {cand.source}/{cand.split}/{cand.image_id}: {error}", flush=True)
                        continue
                    if sha in used_sha or md5 in used_md5:
                        print(f"[SKIP] {cand.image_id}: duplicate SHA-256/MD5", flush=True)
                        continue
                    used_sha.add(sha)
                    used_md5.add(md5)
                    selected_records.append((cls_id, cand, tmp_path, sha, md5, width, height))
                    picked_per_class[cls_id] += 1

        # Order final saved files cleanly by class (apple, banana, pear, orange) then image_id.
        selected_records.sort(key=lambda item: (item[0], item[1].image_id))
        manifest_images: list[dict] = []
        for idx, (primary_cls, cand, tmp_path, sha, md5, width, height) in enumerate(
            selected_records, 1
        ):
            file_name = f"{idx:02d}_{CLASSES[primary_cls]}_{cand.split}_{cand.image_id}.jpg"
            dst = images_dir / file_name
            shutil.copy2(tmp_path, dst)
            manifest_images.append(
                {
                    "index": idx,
                    "file_name": file_name,
                    "source": cand.source,
                    "split": cand.split,
                    "image_id": cand.image_id,
                    "primary_class": CLASSES[primary_cls],
                    "expected_classes": [CLASSES[c] for c in sorted(cand.classes)],
                    "scene_tags": cand.scene_tags,
                    "is_multi_fruit": cand.is_multi_fruit,
                    "is_banana_bunch": cand.is_banana_bunch,
                    "width": width,
                    "height": height,
                    "sha256": sha,
                    "md5": md5,
                    "url": cand.url,
                }
            )

    # Final independent zero-leakage assertion on saved files.
    saved_files = sorted(p for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    saved_sha = {file_digests(p)[0] for p in saved_files}
    saved_md5 = {file_digests(p)[1] for p in saved_files}
    if saved_sha & protected_sha or saved_md5 & protected_md5:
        raise RuntimeError("Leakage detected between external_ood_eval and protected pools!")
    if any(item["image_id"] in excluded_ids for item in manifest_images):
        raise RuntimeError("Excluded image_id found in external_ood_eval!")
    if len(saved_sha) != len(saved_files):
        raise RuntimeError("Internal duplicate SHA-256 found in external_ood_eval!")

    manifest = {
        "seed": SEED,
        "per_class_target": per_class,
        "total_images": len(manifest_images),
        "primary_class_counts": {
            CLASSES[i]: sum(1 for item in manifest_images if item["primary_class"] == CLASSES[i])
            for i in range(len(CLASSES))
        },
        "leakage_audit": {
            "lvis_exp2_excluded_ids": len(lvis_exp2_ids),
            "exp3_excluded_ids": len(exp3_excluded_ids),
            "open_pool_disk_ids": len(open_pool_disk_ids),
            "open_pool_algorithmic_candidates_excluded": open_pool_eligible_count,
            "protected_local_dirs": scanned_dirs,
            "protected_unique_sha256": len(protected_sha),
            "sha256_overlap": 0,
            "md5_overlap": 0,
            "image_id_overlap": 0,
        },
        "images": manifest_images,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[DONE] Saved {len(manifest_images)} verified zero-leakage OOD images to "
        f"{images_dir.relative_to(ROOT)} ({manifest['primary_class_counts']})",
        flush=True,
    )
    return manifest


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def render_contact_sheet(
    records: list[dict],
    model_name: str,
    imgsz: int | tuple[int, int],
    conf: float,
    iou: float,
    out_path: Path,
) -> None:
    if not records:
        raise ValueError("No records to render into contact sheet")

    cols = 6 if len(records) >= 25 else 5
    rows = (len(records) + cols - 1) // cols
    tile_w, tile_h = 440, 410
    header_h = 42
    banner_h = 68

    sheet = Image.new("RGB", (cols * tile_w, banner_h + rows * tile_h), (20, 22, 26))
    draw = ImageDraw.Draw(sheet)

    banner_font = load_font(18)
    legend_font = load_font(14)
    tile_font = load_font(13)
    box_font = load_font(12)

    total_dets = sum(len(r["detections"]) for r in records)
    class_totals = Counter(d["class"] for r in records for d in r["detections"])
    banner_text = (
        f"External OOD Eval | {model_name} | imgsz={imgsz} conf={conf:.2f} iou={iou:.2f} "
        f"agnostic_nms=True | {len(records)} imgs, {total_dets} dets"
    )
    draw.text((16, 12), banner_text, fill=(242, 244, 248), font=banner_font)

    # Color legend in second banner line.
    lx = 16
    for idx, cls_name in enumerate(CLASSES):
        color = CLASS_COLORS[idx]
        draw.rectangle((lx, 40, lx + 14, 54), fill=color)
        label = f"{cls_name}: {class_totals[cls_name]}"
        draw.text((lx + 20, 39), label, fill=(220, 224, 232), font=legend_font)
        lx += int(draw.textlength(label, font=legend_font)) + 42

    for idx, rec in enumerate(records):
        row_idx, col_idx = divmod(idx, cols)
        ox = col_idx * tile_w
        oy = banner_h + row_idx * tile_h

        # Tile frame background.
        draw.rectangle(
            (ox + 3, oy + 3, ox + tile_w - 4, oy + tile_h - 4),
            fill=(30, 33, 40),
            outline=(52, 57, 68),
            width=1,
        )

        with Image.open(rec["path"]) as raw:
            im = ImageOps.exif_transpose(raw).convert("RGB")
        orig_w, orig_h = im.size
        avail_w = tile_w - 16
        avail_h = tile_h - header_h - 12
        scale = min(avail_w / orig_w, avail_h / orig_h)
        new_w = max(1, round(orig_w * scale))
        new_h = max(1, round(orig_h * scale))
        resized = im.resize((new_w, new_h), Image.Resampling.LANCZOS)

        px = ox + (tile_w - new_w) // 2
        py = oy + header_h + (avail_h - new_h) // 2
        sheet.paste(resized, (px, py))

        # Draw detections in crisp tile pixel space.
        for det in rec["detections"]:
            cls_id = det["class_id"]
            score = det["conf"]
            x1, y1, x2, y2 = det["xyxy"]
            tx1 = px + x1 * scale
            ty1 = py + y1 * scale
            tx2 = px + x2 * scale
            ty2 = py + y2 * scale
            color = CLASS_COLORS[cls_id % len(CLASS_COLORS)]
            draw.rectangle((tx1, ty1, tx2, ty2), outline=color, width=2)

            tag = f"{CLASS_SHORT[cls_id]} {score:.2f}"
            tw_text = int(draw.textlength(tag, font=box_font))
            th_text = 14
            lx1 = max(px, min(tx1, px + new_w - tw_text - 6))
            ly1 = max(py, ty1 - th_text - 2)
            draw.rectangle((lx1, ly1, lx1 + tw_text + 6, ly1 + th_text + 2), fill=color)
            text_color = (15, 15, 18) if cls_id == 1 else (255, 255, 255)
            draw.text((lx1 + 3, ly1 + 1), tag, fill=text_color, font=box_font)

        # Tile header summarizing expected class/scene vs actual predictions.
        det_counts = Counter(d["class"][0].upper() for d in rec["detections"])
        det_summary = " ".join(f"{k}:{v}" for k, v in sorted(det_counts.items())) or "NONE"
        primary = rec["primary_class"]
        tags = ",".join(rec["scene_tags"][:2])
        primary_hit = any(d["class"] == primary for d in rec["detections"])
        header_color = (155, 235, 170) if primary_hit else (255, 125, 125)
        line1 = f"#{rec['index']:02d} [{primary.upper()} | {tags}]"
        line2 = f"det: {det_summary} (n={len(rec['detections'])})"
        draw.text((ox + 10, oy + 7), line1[:48], fill=(240, 240, 245), font=tile_font)
        draw.text((ox + 10, oy + 23), line2[:48], fill=header_color, font=tile_font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="JPEG", quality=90)


def run_evaluation(
    out_dir: Path,
    model_path: Path,
    conf: float,
    iou: float,
    preview_path: Path,
    report_path: Path,
) -> dict:
    from ultralytics import YOLO

    if not model_path.is_file():
        raise FileNotFoundError(f"ONNX model not found: {model_path}")

    images_dir = out_dir / "images"
    manifest_path = out_dir / "manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        entries = manifest.get("images", [])
    else:
        entries = [
            {
                "index": idx,
                "file_name": p.name,
                "primary_class": "unknown",
                "expected_classes": [],
                "scene_tags": ["local"],
            }
            for idx, p in enumerate(
                sorted(p for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS),
                1,
            )
        ]

    if not entries:
        raise RuntimeError(f"No OOD images found in {images_dir}")

    imgsz = onnx_imgsz(model_path)
    model_sha, _ = file_digests(model_path)
    print(
        f"[INFO] Running {model_path.relative_to(ROOT)} (imgsz={imgsz}, conf={conf:.2f}, "
        f"iou={iou:.2f}, agnostic_nms=True, device=cpu) on {len(entries)} OOD images...",
        flush=True,
    )
    model = YOLO(str(model_path), task="detect")

    records: list[dict] = []
    latencies_ms: list[float] = []
    pred_totals: Counter[str] = Counter()
    by_primary: dict[str, dict] = {
        cls_name: {
            "images": 0,
            "images_with_any_det": 0,
            "images_with_primary_hit": 0,
            "pred_counts": dict.fromkeys(CLASSES, 0),
            "confidences": [],
        }
        for cls_name in CLASSES
    }

    for entry in entries:
        img_path = images_dir / entry["file_name"]
        with Image.open(img_path) as raw:
            img = ImageOps.exif_transpose(raw).convert("RGB")

        start = perf_counter()
        result = model.predict(
            source=img,
            imgsz=imgsz,
            conf=conf,
            iou=iou,
            agnostic_nms=True,
            device="cpu",
            verbose=False,
        )[0]
        elapsed_ms = (perf_counter() - start) * 1000.0
        latencies_ms.append(elapsed_ms)

        dets: list[dict] = []
        boxes = result.boxes
        if boxes is not None and len(boxes) > 0:
            for cls_val, score_val, xyxy in zip(
                boxes.cls.cpu().tolist(),
                boxes.conf.cpu().tolist(),
                boxes.xyxy.cpu().tolist(),
                strict=True,
            ):
                cls_id = int(cls_val)
                cls_name = CLASSES[cls_id]
                score = float(score_val)
                pred_totals[cls_name] += 1
                dets.append(
                    {
                        "class_id": cls_id,
                        "class": cls_name,
                        "conf": round(score, 4),
                        "xyxy": [round(float(v), 2) for v in xyxy],
                    }
                )
        dets.sort(key=lambda d: -d["conf"])

        primary = entry.get("primary_class", "unknown")
        if primary in by_primary:
            bucket = by_primary[primary]
            bucket["images"] += 1
            if dets:
                bucket["images_with_any_det"] += 1
            if any(d["class"] == primary for d in dets):
                bucket["images_with_primary_hit"] += 1
            for d in dets:
                bucket["pred_counts"][d["class"]] += 1
                bucket["confidences"].append(d["conf"])

        records.append(
            {
                "index": entry["index"],
                "file_name": entry["file_name"],
                "path": img_path,
                "primary_class": primary,
                "expected_classes": entry.get("expected_classes", []),
                "scene_tags": entry.get("scene_tags", []),
                "latency_ms": round(elapsed_ms, 2),
                "detections": dets,
            }
        )

    render_contact_sheet(
        records=records,
        model_name=model_path.name,
        imgsz=imgsz,
        conf=conf,
        iou=iou,
        out_path=preview_path,
    )

    per_primary_summary = {}
    for cls_name, bucket in by_primary.items():
        confs = bucket["confidences"]
        per_primary_summary[cls_name] = {
            "images": bucket["images"],
            "images_with_any_det": bucket["images_with_any_det"],
            "images_with_primary_hit": bucket["images_with_primary_hit"],
            "pred_counts": bucket["pred_counts"],
            "mean_conf": round(mean(confs), 4) if confs else 0.0,
        }

    report = {
        "model": str(model_path.relative_to(ROOT)) if model_path.is_relative_to(ROOT) else str(model_path),
        "model_sha256": model_sha,
        "imgsz": imgsz,
        "conf": conf,
        "iou": iou,
        "agnostic_nms": True,
        "device": "cpu",
        "total_images": len(records),
        "images_with_detections": sum(1 for r in records if r["detections"]),
        "total_detections": sum(len(r["detections"]) for r in records),
        "predicted_class_totals": {cls_name: pred_totals[cls_name] for cls_name in CLASSES},
        "mean_latency_ms": round(mean(latencies_ms), 2),
        "by_primary_class": per_primary_summary,
        "preview_path": str(preview_path.relative_to(ROOT))
        if preview_path.is_relative_to(ROOT)
        else str(preview_path),
        "per_image": [
            {k: v for k, v in rec.items() if k != "path"}
            for rec in records
        ],
    }

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print_summary(report)
    return report


def print_summary(report: dict) -> None:
    print("\n=== EXTERNAL OOD EVALUATION SUMMARY ===")
    print(f"Model         : {report['model']} (imgsz={report['imgsz']}, conf={report['conf']:.2f})")
    print(
        f"Images        : {report['total_images']} "
        f"(with detections: {report['images_with_detections']}/{report['total_images']})"
    )
    print(f"Total boxes   : {report['total_detections']} | {report['predicted_class_totals']}")
    print(f"Mean CPU time : {report['mean_latency_ms']:.1f} ms/img")
    print("Per expected primary class bucket:")
    for cls_name in CLASSES:
        stats = report["by_primary_class"][cls_name]
        print(
            f"  {cls_name:<7}: primary_hit={stats['images_with_primary_hit']}/{stats['images']}, "
            f"any_det={stats['images_with_any_det']}/{stats['images']}, "
            f"preds={stats['pred_counts']}, mean_conf={stats['mean_conf']:.3f}"
        )
    print(f"Contact sheet : {report['preview_path']}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=Path("data/external_ood_eval"))
    parser.add_argument("--per-class", type=int, default=9, help="Images per class (9 -> 36 total)")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--model", type=Path, default=Path("models/exp4_best.onnx"))
    parser.add_argument("--conf", type=float, default=0.12)
    parser.add_argument("--iou", type=float, default=0.60)
    parser.add_argument("--preview", type=Path, default=Path("runs/external_ood_exp4_preview.jpg"))
    parser.add_argument("--report", type=Path, default=None)
    parser.add_argument("--redownload", action="store_true", help="Force re-download of OOD set")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--download-only", action="store_true", help="Only prepare/download OOD images")
    mode.add_argument("--eval-only", action="store_true", help="Only run inference on existing OOD images")
    args = parser.parse_args()

    if args.per_class < 1:
        parser.error("--per-class must be positive")
    if args.workers < 1:
        parser.error("--workers must be positive")
    if not 0.0 < args.conf <= 1.0:
        parser.error("--conf must be in (0, 1]")

    out_dir = resolve_repo_path(args.out_dir)
    model_path = resolve_repo_path(args.model)
    preview_path = resolve_repo_path(args.preview)
    report_path = (
        resolve_repo_path(args.report)
        if args.report is not None
        else preview_path.with_name(f"{preview_path.stem}_report.json")
    )

    if not args.eval_only:
        prepare_ood_dataset(
            out_dir=out_dir,
            per_class=args.per_class,
            workers=args.workers,
            redownload=args.redownload,
        )

    if not args.download_only:
        run_evaluation(
            out_dir=out_dir,
            model_path=model_path,
            conf=args.conf,
            iou=args.iou,
            preview_path=preview_path,
            report_path=report_path,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
