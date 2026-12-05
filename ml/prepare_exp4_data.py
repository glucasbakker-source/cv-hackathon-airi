"""Prepare Exp 4 hard negatives, screen negatives, OOD set, and 22-image batch."""

from __future__ import annotations

import argparse
import hashlib
import random
import re
import shutil
import sys
from collections import Counter
from pathlib import Path
from statistics import median

from PIL import Image, ImageDraw, ImageOps
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.banned_images import is_banned_image, load_banned_tokens
from ml.onnx_input import onnx_imgsz

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:
    pass

SEED = 42
CLASSES = ("apple", "banana", "pear", "orange")
CLASS_COLORS = (
    (225, 55, 85),
    (245, 190, 30),
    (55, 185, 110),
    (245, 120, 30),
)
IMAGE_EXTS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".bmp",
    ".tif",
    ".tiff",
    ".heic",
    ".heif",
}
MAX_SIDE = 1280


def list_images(directory: Path, skip_banned: bool = True) -> list[Path]:
    if not directory.is_dir():
        return []
    banned = load_banned_tokens() if skip_banned else ()
    return sorted(
        p
        for p in directory.iterdir()
        if p.is_file()
        and p.suffix.lower() in IMAGE_EXTS
        and (not skip_banned or not is_banned_image(p, tokens=banned))
    )


def file_hashes(path: Path) -> tuple[str, str]:
    data = path.read_bytes()
    return hashlib.sha256(data).hexdigest(), hashlib.md5(data).hexdigest()


def reset_pair_dir(directory: Path, with_labels: bool = True) -> tuple[Path, Path]:
    if directory.exists():
        shutil.rmtree(directory)
    img_dir = directory / "images"
    lbl_dir = directory / "labels"
    img_dir.mkdir(parents=True, exist_ok=True)
    if with_labels:
        lbl_dir.mkdir(parents=True, exist_ok=True)
    return img_dir, lbl_dir


def normalize_to_jpeg(src: Path, dst: Path) -> None:
    with Image.open(src) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
        if max(img.size) > MAX_SIDE:
            img.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        img.save(dst, format="JPEG", quality=92, optimize=True)


def run_detect(
    model: YOLO,
    image_path: Path,
    imgsz: int | tuple[int, int],
    conf: float,
    iou: float = 0.60,
) -> list[tuple[int, float, float, float, float, float]]:
    with Image.open(image_path) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
    result = model.predict(
        source=img,
        imgsz=imgsz,
        conf=conf,
        iou=iou,
        agnostic_nms=True,
        device="cpu",
        verbose=False,
    )[0]
    boxes = result.boxes
    if boxes is None or len(boxes) == 0:
        return []
    cls_ids = boxes.cls.cpu().tolist()
    confs = boxes.conf.cpu().tolist()
    xywhn = boxes.xywhn.cpu().tolist()
    parsed = []
    for cls_id, score, (xc, yc, w, h) in zip(cls_ids, confs, xywhn, strict=True):
        xc_c = min(max(float(xc), 0.0), 1.0)
        yc_c = min(max(float(yc), 0.0), 1.0)
        w_c = min(max(float(w), 0.0), 1.0)
        h_c = min(max(float(h), 0.0), 1.0)
        parsed.append((int(cls_id), float(score), xc_c, yc_c, w_c, h_c))
    return parsed


def extract_img_number(stem: str) -> int | None:
    match = re.search(r"IMG_(\d+)", stem)
    return int(match.group(1)) if match else None


def is_burst_close(stem: str, selected_nums: list[int], min_gap: int = 2) -> bool:
    num = extract_img_number(stem)
    if num is None:
        return False
    return any(abs(num - other) < min_gap for other in selected_nums)


def pick_diverse(
    ranked: list[dict],
    target_count: int,
    already_used: set[str],
    selected_nums: list[int],
) -> list[dict]:
    chosen: list[dict] = []
    for min_gap in (3, 1, 0):
        for item in ranked:
            if len(chosen) >= target_count:
                return chosen
            stem = item["path"].stem
            if stem in already_used:
                continue
            if min_gap > 0 and is_burst_close(stem, selected_nums, min_gap=min_gap):
                continue
            chosen.append(item)
            already_used.add(stem)
            num = extract_img_number(stem)
            if num is not None:
                selected_nums.append(num)
    return chosen


def save_preview_sheet(
    selected: list[dict],
    draft_conf: float,
    out_path: Path,
) -> None:
    cols = 4
    rows = (len(selected) + cols - 1) // cols
    tw, th = 360, 360
    sheet = Image.new("RGB", (cols * tw, rows * th), (24, 24, 28))
    draw = ImageDraw.Draw(sheet)

    for idx, item in enumerate(selected):
        path = item["path"]
        dets = [d for d in item["dets"] if d[1] >= draft_conf]
        with Image.open(path) as raw:
            im = ImageOps.exif_transpose(raw).convert("RGB")
        w0, h0 = im.size
        im_draw = ImageDraw.Draw(im)
        for cls_id, score, xc, yc, w, h in dets:
            x1 = (xc - w / 2.0) * w0
            y1 = (yc - h / 2.0) * h0
            x2 = (xc + w / 2.0) * w0
            y2 = (yc + h / 2.0) * h0
            color = CLASS_COLORS[cls_id % len(CLASS_COLORS)]
            im_draw.rectangle((x1, y1, x2, y2), outline=color, width=max(2, w0 // 260))
            tag = f"{CLASSES[cls_id][:3]} {score:.2f}"
            im_draw.text((max(2, x1 + 3), max(2, y1 + 3)), tag, fill=color)

        im.thumbnail((tw - 12, th - 36), Image.Resampling.LANCZOS)
        r, c = divmod(idx, cols)
        sheet.paste(im, (c * tw + 6, r * th + 30))
        counts = Counter(CLASSES[d[0]][0].upper() for d in dets)
        summary = " ".join(f"{k}:{v}" for k, v in sorted(counts.items())) or "0"
        header = f"{idx + 1:02d} {path.stem} [{item['bucket']}] {summary}"
        draw.text((c * tw + 6, r * th + 6), header[:48], fill=(255, 235, 130))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="JPEG", quality=90)


def collect_dir_hashes(directory: Path) -> tuple[set[str], set[str]]:
    sha_set: set[str] = set()
    md5_set: set[str] = set()
    for img in list_images(directory):
        sha, md5 = file_hashes(img)
        sha_set.add(sha)
        md5_set.add(md5)
    return sha_set, md5_set


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare Exp 4 datasets.")
    parser.add_argument("--model", default="models/best.onnx")
    parser.add_argument("--hard-neg-src", default="data/hard_neg_candidates")
    parser.add_argument("--screens-src", default="data/raw_screens_train")
    parser.add_argument("--ood-src", default="data/raw_ood_sanity")
    parser.add_argument("--own-work-train", default="data/own_work/train/images")
    parser.add_argument("--own-train", default="data/own_train/images")
    parser.add_argument("--own-val", default="data/own_val/images")
    parser.add_argument("--holdout-count", type=int, default=100)
    parser.add_argument("--top-hard-neg", type=int, default=38)
    parser.add_argument("--batch-a", type=int, default=14)
    parser.add_argument("--batch-b", type=int, default=8)
    parser.add_argument("--draft-conf", type=float, default=0.22)
    args = parser.parse_args()

    model_path = (ROOT / args.model).resolve()
    imgsz = onnx_imgsz(model_path)
    print(f"[INFO] Loading ONNX model: {model_path.name} (imgsz={imgsz})")
    model = YOLO(str(model_path), task="detect")

    # 1. Split 374 hard_neg_candidates -> 100 holdout + mine Top-38 from 274
    cand_imgs = list_images(ROOT / args.hard_neg_src)
    if len(cand_imgs) < args.holdout_count + args.top_hard_neg:
        raise RuntimeError(f"Not enough hard_neg_candidates: {len(cand_imgs)}")
    shuffled = list(cand_imgs)
    random.Random(SEED).shuffle(shuffled)
    holdout_imgs = sorted(shuffled[: args.holdout_count], key=lambda p: p.name)
    mine_imgs = sorted(shuffled[args.holdout_count :], key=lambda p: p.name)

    holdout_img_dir, holdout_lbl_dir = reset_pair_dir(ROOT / "data/empty_holdout_100")
    for p in holdout_imgs:
        shutil.copy2(p, holdout_img_dir / p.name)
        (holdout_lbl_dir / f"{p.stem}.txt").write_text("", encoding="utf-8")
    print(f"[1/4] Copied {len(holdout_imgs)} untouched holdout images.")

    scored_neg = []
    for idx, p in enumerate(mine_imgs, 1):
        dets = run_detect(model, p, imgsz=imgsz, conf=0.15, iou=0.60)
        max_conf = max((d[1] for d in dets), default=0.0)
        scored_neg.append((max_conf, len(dets), p.name, p))
        if idx % 60 == 0 or idx == len(mine_imgs):
            print(f"      Mined {idx}/{len(mine_imgs)} empty candidates...")

    scored_neg.sort(key=lambda row: (-row[0], -row[1], row[2]))
    fp_any = sum(1 for row in scored_neg if row[0] > 0.0)
    top_neg = scored_neg[: args.top_hard_neg]

    hard_img_dir, hard_lbl_dir = reset_pair_dir(ROOT / "data/hard_neg_exp4")
    for _, _, _, p in top_neg:
        shutil.copy2(p, hard_img_dir / p.name)
        (hard_lbl_dir / f"{p.stem}.txt").write_text("", encoding="utf-8")
    print(
        f"[1/4] Selected Top-{len(top_neg)} hard negatives "
        f"(total with FP@0.15: {fp_any}/{len(mine_imgs)}, "
        f"top conf range: {top_neg[0][0]:.3f}..{top_neg[-1][0]:.3f})."
    )

    # 2. Normalize raw_screens_train -> hard_neg_exp4 & raw_ood_sanity -> ood_sanity
    screen_imgs = list_images(ROOT / args.screens_src)
    for idx, p in enumerate(screen_imgs, 1):
        stem = f"screen_neg_{idx:03d}"
        normalize_to_jpeg(p, hard_img_dir / f"{stem}.jpg")
        (hard_lbl_dir / f"{stem}.txt").write_text("", encoding="utf-8")

    ood_imgs = list_images(ROOT / args.ood_src)
    ood_img_dir, _ = reset_pair_dir(ROOT / "data/ood_sanity", with_labels=False)
    for p in ood_imgs:
        normalize_to_jpeg(p, ood_img_dir / f"{p.stem}.jpg")
    print(
        f"[2/4] Normalized {len(screen_imgs)} screen negatives into hard_neg_exp4 "
        f"and {len(ood_imgs)} OOD sanity images into data/ood_sanity/images."
    )

    # 3. Mine 22 hard unused tr_pos_* frames from data/own_work/train/images
    own_train_imgs = list_images(ROOT / args.own_train)
    own_val_imgs = list_images(ROOT / args.own_val)
    used_stems = {p.stem for p in own_train_imgs} | {p.stem for p in own_val_imgs}
    used_sha = {file_hashes(p)[0] for p in (*own_train_imgs, *own_val_imgs)}

    pos_candidates = []
    for p in list_images(ROOT / args.own_work_train):
        if not p.name.startswith("tr_pos_"):
            continue
        if p.stem in used_stems:
            continue
        if file_hashes(p)[0] in used_sha:
            continue
        pos_candidates.append(p)

    print(f"[3/4] Scanning {len(pos_candidates)} unused tr_pos_* frames...")
    analyzed = []
    for idx, p in enumerate(pos_candidates, 1):
        dets = run_detect(model, p, imgsz=imgsz, conf=0.20, iou=0.60)
        areas = [d[4] * d[5] for d in dets]
        banana_cnt = sum(1 for d in dets if d[0] == 1)
        orange_cnt = sum(1 for d in dets if d[0] == 3)
        apple_cnt = sum(1 for d in dets if d[0] == 0)
        med_area = median(areas) if areas else 1.0
        min_orange_area = min((d[4] * d[5] for d in dets if d[0] == 3), default=1.0)
        analyzed.append(
            {
                "path": p,
                "dets": dets,
                "banana_cnt": banana_cnt,
                "orange_cnt": orange_cnt,
                "apple_cnt": apple_cnt,
                "med_area": med_area,
                "min_orange_area": min_orange_area,
                "has_apple_orange": apple_cnt >= 1 and orange_cnt >= 1,
            }
        )
        if idx % 70 == 0 or idx == len(pos_candidates):
            print(f"      Scanned {idx}/{len(pos_candidates)} unused tr_pos_*...")

    # Bucket A: >= 3 bananas OR median_area < 0.03
    bucket_a_pool = [
        item
        for item in analyzed
        if item["banana_cnt"] >= 3 or (item["dets"] and item["med_area"] < 0.03)
    ]
    bucket_a_pool.sort(
        key=lambda x: (
            -(1 if x["banana_cnt"] >= 3 and x["med_area"] < 0.03 else 0),
            -min(x["banana_cnt"], 6),
            x["med_area"],
            -len(x["dets"]),
            x["path"].name,
        )
    )

    # Bucket B: apple+orange co-occurrence or small oranges
    bucket_b_strict = [
        item
        for item in analyzed
        if item["has_apple_orange"]
        or (item["orange_cnt"] >= 1 and item["min_orange_area"] < 0.035)
    ]
    bucket_b_strict.sort(
        key=lambda x: (
            -(1 if x["has_apple_orange"] else 0),
            x["min_orange_area"],
            x["med_area"],
            x["path"].name,
        )
    )
    bucket_b_fallback = [item for item in analyzed if item["orange_cnt"] >= 1]
    bucket_b_fallback.sort(
        key=lambda x: (x["min_orange_area"], x["med_area"], x["path"].name)
    )

    used_pick_stems: set[str] = set()
    selected_nums: list[int] = []

    picked_a = pick_diverse(
        bucket_a_pool,
        args.batch_a,
        used_pick_stems,
        selected_nums,
    )
    for item in picked_a:
        item["bucket"] = "A"

    picked_b = pick_diverse(
        bucket_b_strict,
        args.batch_b,
        used_pick_stems,
        selected_nums,
    )
    if len(picked_b) < args.batch_b:
        picked_b.extend(
            pick_diverse(
                bucket_b_fallback,
                args.batch_b - len(picked_b),
                used_pick_stems,
                selected_nums,
            )
        )
    for item in picked_b:
        item["bucket"] = "B"

    selected = picked_a + picked_b
    target_total = args.batch_a + args.batch_b
    if len(selected) < target_total:
        fallback = sorted(analyzed, key=lambda x: (x["med_area"], x["path"].name))
        extra = pick_diverse(
            fallback, target_total - len(selected), used_pick_stems, selected_nums
        )
        for item in extra:
            item["bucket"] = "F"
        selected.extend(extra)

    batch_img_dir, batch_lbl_dir = reset_pair_dir(ROOT / "data/relabel_batch_22")
    draft_counts: Counter[str] = Counter()
    for item in selected:
        p = item["path"]
        shutil.copy2(p, batch_img_dir / p.name)
        lines = []
        for cls_id, score, xc, yc, w, h in item["dets"]:
            if score >= args.draft_conf:
                lines.append(f"{cls_id} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}")
                draft_counts[CLASSES[cls_id]] += 1
        content = ("\n".join(lines) + "\n") if lines else ""
        (batch_lbl_dir / f"{p.stem}.txt").write_text(content, encoding="utf-8")

    # MakeSense.ai requires labels.txt inside the imported labels directory.
    (batch_lbl_dir / "labels.txt").write_text(
        "\n".join(CLASSES) + "\n", encoding="utf-8"
    )
    preview_path = ROOT / "runs/relabel_batch_22_preview.jpg"
    save_preview_sheet(selected, args.draft_conf, preview_path)
    print(
        f"[3/4] Prepared {len(selected)} images in data/relabel_batch_22 "
        f"(A={len(picked_a)}, B={len(picked_b)}), draft boxes={dict(draft_counts)}."
    )

    # 4. Strict zero-leakage check (SHA-256 and MD5)
    train_sha, train_md5 = set(), set()
    for d in (hard_img_dir, batch_img_dir):
        s, m = collect_dir_hashes(d)
        train_sha |= s
        train_md5 |= m

    eval_sha, eval_md5 = set(), set()
    for d in (ROOT / args.own_val, holdout_img_dir, ood_img_dir):
        s, m = collect_dir_hashes(d)
        eval_sha |= s
        eval_md5 |= m

    batch_sha, batch_md5 = collect_dir_hashes(batch_img_dir)
    exist_train_sha, exist_train_md5 = collect_dir_hashes(ROOT / args.own_train)

    sha_leak = train_sha & eval_sha
    md5_leak = train_md5 & eval_md5
    dup_in_train_sha = batch_sha & exist_train_sha
    dup_in_train_md5 = batch_md5 & exist_train_md5
    if sha_leak or md5_leak or dup_in_train_sha or dup_in_train_md5:
        raise RuntimeError(
            f"Leakage/duplicate detected! eval_sha={len(sha_leak)}, "
            f"eval_md5={len(md5_leak)}, train_dup_sha={len(dup_in_train_sha)}, "
            f"train_dup_md5={len(dup_in_train_md5)}"
        )

    print("\n=== EXP 4 DATA PREP REPORT (0% LEAKAGE VERIFIED) ===")
    print(f"data/empty_holdout_100/images : {len(list_images(holdout_img_dir))}")
    print(
        f"data/hard_neg_exp4/images     : {len(list_images(hard_img_dir))} "
        f"({len(top_neg)} mined + {len(screen_imgs)} screens)"
    )
    print(f"data/ood_sanity/images        : {len(list_images(ood_img_dir))}")
    print(f"data/relabel_batch_22/images  : {len(list_images(batch_img_dir))}")
    print(f"Preview contact sheet         : {preview_path.relative_to(ROOT)}")
    print("SHA-256 overlap with eval     : 0")
    print("MD5 overlap with eval         : 0")
    print("Duplicate vs own_train        : 0")


if __name__ == "__main__":
    main()
