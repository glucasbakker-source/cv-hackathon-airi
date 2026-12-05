from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

from ml.audit_dataset import (
    BRIEF_QUOTAS,
    audit_dataset,
    create_synthetic_dataset,
    inject_leakage_scenario,
    save_splits_manifest,
)
from ml.prepare_and_prelabel import (
    DetectionBox,
    build_oiv7_class_mapping,
    classify_prelabel_bucket,
    compute_dhash,
    hamming_distance,
    normalize_and_encode_jpeg,
    prepare_and_deduplicate,
    render_contact_sheets,
    write_data_yaml,
    write_empty_labels,
)


def _make_pattern_image(seed: int, size: tuple[int, int] = (320, 240)) -> Image.Image:
    rng = np.random.default_rng(seed)
    w, h = size
    # Coarse random blocks + shapes so distinct seeds have large dHash distances
    grid = rng.integers(0, 255, size=(12, 16, 3), dtype=np.uint8)
    img = Image.fromarray(grid, mode="RGB").resize((w, h), Image.Resampling.BILINEAR)
    draw = ImageDraw.Draw(img)
    for _ in range(5):
        x0 = int(rng.integers(0, w // 2))
        y0 = int(rng.integers(0, h // 2))
        x1 = int(rng.integers(w // 2, w))
        y1 = int(rng.integers(h // 2, h))
        color = tuple(int(c) for c in rng.integers(0, 255, size=3))
        draw.rectangle([x0, y0, x1, y1], fill=color)
    return img


def test_normalize_exif_transpose_and_downscale(tmp_path: Path) -> None:
    # Create a wide 2000x1000 image with EXIF Orientation=6 (rotate 90 CW -> 1000x2000)
    src = _make_pattern_image(seed=1, size=(2000, 1000))
    exif = Image.Exif()
    exif[274] = 6  # Rotate 90 CW
    src_path = tmp_path / "rotated.jpg"
    src.save(src_path, format="JPEG", exif=exif, quality=95)

    jpeg_bytes, dhash, width, height = normalize_and_encode_jpeg(src_path, max_side=1280)
    assert isinstance(dhash, int)
    assert width == 640
    assert height == 1280
    assert len(jpeg_bytes) > 0

    out_path = tmp_path / "normalized.jpg"
    out_path.write_bytes(jpeg_bytes)
    with Image.open(out_path) as reloaded:
        assert reloaded.size == (640, 1280)
        assert reloaded.mode == "RGB"
        assert reloaded.getexif().get(274) is None


def test_dhash_near_duplicate_vs_distinct() -> None:
    img_a = _make_pattern_image(seed=10, size=(640, 480))
    # Slight brightness tweak simulates burst shot / near-duplicate
    arr_near = np.clip(np.asarray(img_a, dtype=np.int16) + 3, 0, 255).astype(np.uint8)
    img_near = Image.fromarray(arr_near, mode="RGB")
    img_b = _make_pattern_image(seed=99, size=(640, 480))

    h_a = compute_dhash(img_a)
    h_near = compute_dhash(img_near)
    h_b = compute_dhash(img_b)

    assert hamming_distance(h_a, h_a) == 0
    assert hamming_distance(h_a, h_near) <= 4
    assert hamming_distance(h_a, h_b) > 4


def test_prepare_and_deduplicate_zero_train_val_leakage(tmp_path: Path) -> None:
    raw_dir = tmp_path / "raw_own"
    out_dir = tmp_path / "own_work"
    for sub in ("train_pos", "train_empty", "val_pos", "val_empty"):
        (raw_dir / sub).mkdir(parents=True)

    # Distinct base images
    val_pos_img = _make_pattern_image(seed=101, size=(1600, 1200))
    val_emp_img = _make_pattern_image(seed=102, size=(800, 600))
    tr_pos_unique = _make_pattern_image(seed=103, size=(1500, 1000))
    tr_emp_unique = _make_pattern_image(seed=104, size=(900, 600))

    # Save val images + an exact duplicate inside val_pos
    val_pos_img.save(raw_dir / "val_pos" / "IMG_0001.jpg", quality=95)
    val_pos_img.save(raw_dir / "val_pos" / "IMG_0002_dup.jpg", quality=95)
    val_emp_img.save(raw_dir / "val_empty" / "IMG_0003.jpg", quality=95)

    # Save train images:
    # - unique train_pos
    # - exact copy of val_pos (MUST be dropped from train, kept in val!)
    # - near-duplicate of val_empty (MUST be dropped from train, kept in val!)
    # - near-duplicate of tr_pos_unique inside train (MUST be dropped!)
    # - non-image .AAE sidecar (MUST be skipped cleanly)
    tr_pos_unique.save(raw_dir / "train_pos" / "IMG_1001.jpg", quality=95)
    val_pos_img.save(raw_dir / "train_pos" / "IMG_1002_leak_exact.jpg", quality=95)

    near_val_emp = Image.fromarray(
        np.clip(np.asarray(val_emp_img, dtype=np.int16) + 2, 0, 255).astype(np.uint8),
        mode="RGB",
    )
    near_val_emp.save(raw_dir / "train_empty" / "IMG_1003_leak_near.jpg", quality=95)

    near_tr_pos = Image.fromarray(
        np.clip(np.asarray(tr_pos_unique, dtype=np.int16) + 2, 0, 255).astype(np.uint8),
        mode="RGB",
    )
    near_tr_pos.save(raw_dir / "train_pos" / "IMG_1004_within_near.jpg", quality=95)
    (raw_dir / "train_pos" / "IMG_1001.AAE").write_text("<plist/>", encoding="utf-8")
    tr_emp_unique.save(raw_dir / "train_empty" / "IMG_1005.jpg", quality=95)

    kept, dropped, raw_counts = prepare_and_deduplicate(raw_dir=raw_dir, out_dir=out_dir, dhash_threshold=4)
    empty_written = write_empty_labels(kept)
    yaml_path = write_data_yaml(out_dir)

    assert raw_counts == {"val_pos": 2, "val_empty": 1, "train_pos": 3, "train_empty": 2}
    assert len(kept["val"]) == 2
    assert len(kept["train"]) == 2
    assert empty_written == 2
    assert yaml_path.exists()

    val_names = sorted(r.output_image_path.name for r in kept["val"])
    train_names = sorted(r.output_image_path.name for r in kept["train"])
    assert val_names == ["va_emp_IMG_0003.jpg", "va_pos_IMG_0001.jpg"]
    assert train_names == ["tr_emp_IMG_1005.jpg", "tr_pos_IMG_1001.jpg"]

    # Check empty labels exist and are empty
    assert (out_dir / "val" / "labels" / "va_emp_IMG_0003.txt").read_text(encoding="utf-8") == ""
    assert (out_dir / "train" / "labels" / "tr_emp_IMG_1005.txt").read_text(encoding="utf-8") == ""

    # Check cross-split leak drops were explicitly recorded
    leak_reasons = [d.reason for d in dropped if "train_val_overlap" in d.reason]
    assert len(leak_reasons) == 2
    assert any(d.reason == "non_image_skipped" for d in dropped)

    # Check contact sheet rendering on kept records
    for rec in kept["val"]:
        rec.detections = [DetectionBox(class_id=0, xc=0.5, yc=0.5, w=0.3, h=0.3, conf=0.88)]
        rec.review_bucket = "easy_single"
    sheets = render_contact_sheets(kept["val"], tmp_path / "sheets", prefix="easy_single", rows=5, cols=5)
    assert len(sheets) == 1
    assert sheets[0].exists()


@pytest.mark.parametrize(
    ("detections", "expected_bucket"),
    [
        ([DetectionBox(0, 0.5, 0.5, 0.2, 0.2, 0.65)], "easy_single"),
        ([DetectionBox(2, 0.5, 0.5, 0.2, 0.2, 0.91)], "easy_single"),
        ([DetectionBox(3, 0.5, 0.5, 0.2, 0.2, 0.72)], "easy_single"),
        ([DetectionBox(1, 0.5, 0.5, 0.2, 0.2, 0.99)], "hard_review"),  # banana -> always hard_review
        ([DetectionBox(0, 0.5, 0.5, 0.2, 0.2, 0.64)], "hard_review"),  # conf < 0.65 -> hard_review
        ([], "hard_review"),  # 0 boxes -> hard_review
        (
            [
                DetectionBox(0, 0.3, 0.5, 0.2, 0.2, 0.90),
                DetectionBox(3, 0.7, 0.5, 0.2, 0.2, 0.88),
            ],
            "hard_review",
        ),  # >=2 boxes -> hard_review
    ],
)
def test_classify_prelabel_bucket(detections: list[DetectionBox], expected_bucket: str) -> None:
    bucket, reasons = classify_prelabel_bucket(detections, easy_conf=0.65)
    assert bucket == expected_bucket
    assert len(reasons) >= 1


def test_build_oiv7_class_mapping() -> None:
    sample_names = {10: "Apple", 21: "Banana", 210: "Fruit", 306: "Lemon", 356: "Orange", 375: "Pear"}
    mapping = build_oiv7_class_mapping(sample_names)
    assert mapping == {10: 0, 21: 1, 356: 3, 375: 2}

    with pytest.raises(ValueError, match="Could not find target classes"):
        build_oiv7_class_mapping({10: "Apple", 21: "Banana"})


def test_audit_dataset_2split_leak_and_manifest(tmp_path: Path) -> None:
    ds_dir = create_synthetic_dataset(tmp_path / "ds_2split", include_test=False)

    clean = audit_dataset(ds_dir, require_background=True, require_test=False, check_quotas=False)
    assert clean.ok
    assert clean.present_splits == ["train", "val"]

    # Manifest export
    manifest_path = tmp_path / "configs" / "splits.csv"
    save_splits_manifest(clean, manifest_path, base_dir=tmp_path)
    rows = list(csv.DictReader(manifest_path.open("r", encoding="utf-8")))
    assert len(rows) == 5
    assert all(":" not in row["image_path"] for row in rows)  # no hardcoded Windows drive path
    assert {"apple", "banana", "pear", "orange"}.issubset(rows[0].keys())

    # Quotas fail on tiny 5-image dataset
    quota_fail = audit_dataset(ds_dir, require_background=True, require_test=False, check_quotas=True)
    assert not quota_fail.ok
    assert any("[QUOTA]" in err for err in quota_fail.errors)

    # Leakage between train and val in 2-split mode is caught
    inject_leakage_scenario(ds_dir, target_split="val")
    leaked = audit_dataset(ds_dir, require_background=True, require_test=False, check_quotas=False)
    assert not leaked.ok
    assert any("DATA LEAKAGE (MD5=" in err for err in leaked.errors)
    assert any("DATA LEAKAGE (scene_id='scene01')" in err for err in leaked.errors)


def test_audit_dataset_passes_exact_brief_quotas(tmp_path: Path) -> None:
    """Builds a minimal synthetic dataset satisfying exact docs/BRIEF.md quotas."""
    ds_dir = tmp_path / "ds_quota_ok"
    ds_dir.mkdir(parents=True, exist_ok=True)
    (ds_dir / "data.yaml").write_text(
        "nc: 4\nnames:\n  0: apple\n  1: banana\n  2: pear\n  3: orange\n",
        encoding="utf-8",
    )

    def _populate(split: str, n_pos: int, n_empty: int, prefix: str) -> None:
        img_dir = ds_dir / split / "images"
        lbl_dir = ds_dir / split / "labels"
        img_dir.mkdir(parents=True, exist_ok=True)
        lbl_dir.mkdir(parents=True, exist_ok=True)

        # Unique tiny solid-colored JPEG per file so MD5s are all unique
        for i in range(n_pos + n_empty):
            is_empty = i >= n_pos
            tag = "emp" if is_empty else "pos"
            stem = f"{prefix}_{tag}_{i:04d}"
            # Unique random 16x16 image per file so MD5 never collides across files
            base_seed = i + (10_000 if split == "val" else 0)
            arr = np.random.default_rng(base_seed).integers(0, 256, size=(16, 16, 3), dtype=np.uint8)
            Image.fromarray(arr, mode="RGB").save(img_dir / f"{stem}.jpg", format="JPEG")

            if is_empty:
                (lbl_dir / f"{stem}.txt").write_text("", encoding="utf-8")
            else:
                # Put 1 box of each class in cycles (or 2 boxes to hit >=40 / >=15 per class)
                c1 = i % 4
                c2 = (i + 1) % 4
                (lbl_dir / f"{stem}.txt").write_text(
                    f"{c1} 0.300000 0.500000 0.200000 0.200000\n"
                    f"{c2} 0.700000 0.500000 0.200000 0.200000\n",
                    encoding="utf-8",
                )

    # train: 120 pos + 30 empty = 150 images; 240 boxes = 60 per class (>= 40)
    _populate("train", n_pos=120, n_empty=30, prefix="tr")
    # val: 40 pos + 10 empty = 50 images; 80 boxes = 20 per class (>= 15)
    _populate("val", n_pos=40, n_empty=10, prefix="va")

    report = audit_dataset(
        ds_dir,
        require_background=True,
        require_test=False,
        check_quotas=True,
        quotas=BRIEF_QUOTAS,
    )
    assert report.ok, f"Unexpected errors: {report.errors}"
    assert report.warnings == []


def test_audit_dataset_blocks_banned_images(tmp_path: Path) -> None:
    ds_dir = create_synthetic_dataset(tmp_path / "ds_banned", include_test=False)
    img_path = ds_dir / "train" / "images" / "tr_pos_IMG_3829.jpg"
    lbl_path = ds_dir / "train" / "labels" / "tr_pos_IMG_3829.txt"
    Image.new("RGB", (32, 32), (120, 40, 40)).save(img_path, format="JPEG")
    lbl_path.write_text("0 0.5 0.5 0.2 0.2\n", encoding="utf-8")

    report = audit_dataset(ds_dir, require_background=True, require_test=False)
    assert not report.ok
    assert any("[BANNED]" in err and "IMG_3829" in err for err in report.errors)
