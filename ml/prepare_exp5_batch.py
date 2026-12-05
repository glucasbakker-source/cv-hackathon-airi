"""Mine 30 high-impact unused tr_pos_* frames using Exp 4 for surgical Exp 5."""

from __future__ import annotations

import argparse
import hashlib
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

CLASSES = ("apple", "banana", "pear", "orange")
CLASS_COLORS = (
    (225, 55, 85),
    (245, 190, 30),
    (55, 185, 110),
    (245, 120, 30),
)
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def list_images(directory: Path) -> list[Path]:
    if not directory.is_dir():
        return []
    banned = load_banned_tokens()
    return sorted(
        p
        for p in directory.iterdir()
        if p.is_file()
        and p.suffix.lower() in IMAGE_EXTS
        and not is_banned_image(p, tokens=banned)
    )


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def box_iou_xywh(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> float:
    ax1, ay1 = a[0] - a[2] / 2.0, a[1] - a[3] / 2.0
    ax2, ay2 = a[0] + a[2] / 2.0, a[1] + a[3] / 2.0
    bx1, by1 = b[0] - b[2] / 2.0, b[1] - b[3] / 2.0
    bx2, by2 = b[0] + b[2] / 2.0, b[1] + b[3] / 2.0
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def run_detect(
    model: YOLO,
    image_path: Path,
    imgsz: int | tuple[int, int],
    conf: float = 0.08,
) -> list[tuple[int, float, float, float, float, float]]:
    with Image.open(image_path) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
    res = model.predict(
        source=img,
        imgsz=imgsz,
        conf=conf,
        iou=0.60,
        agnostic_nms=True,
        device="cpu",
        verbose=False,
    )[0]
    boxes = res.boxes
    if boxes is None or len(boxes) == 0:
        return []
    out = []
    for cid, sc, (xc, yc, w, h) in zip(
        boxes.cls.cpu().tolist(),
        boxes.conf.cpu().tolist(),
        boxes.xywhn.cpu().tolist(),
        strict=True,
    ):
        out.append(
            (
                int(cid),
                float(sc),
                min(max(float(xc), 0.0), 1.0),
                min(max(float(yc), 0.0), 1.0),
                min(max(float(w), 0.0), 1.0),
                min(max(float(h), 0.0), 1.0),
            )
        )
    return out


def extract_img_num(stem: str) -> int | None:
    match = re.search(r"IMG_(\d+)", stem)
    return int(match.group(1)) if match else None


def pick_diverse(
    ranked: list[dict],
    target: int,
    used_stems: set[str],
    used_nums: list[int],
    bucket_tag: str,
) -> list[dict]:
    chosen: list[dict] = []
    for min_gap in (3, 1, 0):
        for item in ranked:
            if len(chosen) >= target:
                return chosen
            stem = item["path"].stem
            if stem in used_stems:
                continue
            num = extract_img_num(stem)
            if (
                min_gap > 0
                and num is not None
                and any(abs(num - other) < min_gap for other in used_nums)
            ):
                continue
            item["bucket"] = bucket_tag
            chosen.append(item)
            used_stems.add(stem)
            if num is not None:
                used_nums.append(num)
    return chosen


def save_preview(selected: list[dict], draft_conf: float, out_path: Path) -> None:
    cols = 5
    rows = (len(selected) + cols - 1) // cols
    tw, th = 340, 340
    sheet = Image.new("RGB", (cols * tw, rows * th), (24, 24, 28))
    draw = ImageDraw.Draw(sheet)
    for idx, item in enumerate(selected):
        p = item["path"]
        dets = [d for d in item["dets"] if d[1] >= draft_conf]
        with Image.open(p) as raw:
            im = ImageOps.exif_transpose(raw).convert("RGB")
        w0, h0 = im.size
        imd = ImageDraw.Draw(im)
        for cid, sc, xc, yc, w, h in dets:
            x1, y1 = (xc - w / 2.0) * w0, (yc - h / 2.0) * h0
            x2, y2 = (xc + w / 2.0) * w0, (yc + h / 2.0) * h0
            col = CLASS_COLORS[cid % len(CLASS_COLORS)]
            imd.rectangle((x1, y1, x2, y2), outline=col, width=max(2, w0 // 240))
            imd.text((max(2, x1 + 3), max(2, y1 + 3)), f"{CLASSES[cid][:3]} {sc:.2f}", fill=col)
        im.thumbnail((tw - 12, th - 36), Image.Resampling.LANCZOS)
        r, c = divmod(idx, cols)
        sheet.paste(im, (c * tw + 6, r * th + 30))
        cnt = Counter(CLASSES[d[0]][0].upper() for d in dets)
        summary = " ".join(f"{k}:{v}" for k, v in sorted(cnt.items())) or "0"
        title = f"{idx + 1:02d} {p.stem} [{item['bucket']}] {summary}"
        draw.text((c * tw + 6, r * th + 6), title[:46], fill=(255, 235, 130))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="JPEG", quality=88)


def main() -> None:
    parser = argparse.ArgumentParser(description="Mine 30 hard frames for Exp 5.")
    parser.add_argument("--model", default="models/exp4_best.onnx")
    parser.add_argument("--own-work-train", default="data/own_work/train/images")
    parser.add_argument("--own-train", default="data/own_train/images")
    parser.add_argument("--own-val", default="data/own_val/images")
    parser.add_argument("--out-dir", default="data/relabel_batch_exp5_30")
    parser.add_argument("--draft-conf", type=float, default=0.12)
    args = parser.parse_args()

    model_path = (ROOT / args.model).resolve()
    imgsz = onnx_imgsz(model_path)
    model = YOLO(str(model_path), task="detect")

    own_train_imgs = list_images(ROOT / args.own_train)
    own_val_imgs = list_images(ROOT / args.own_val)
    used_stems = {p.stem for p in (*own_train_imgs, *own_val_imgs)}
    used_sha = {sha256_file(p) for p in (*own_train_imgs, *own_val_imgs)}

    candidates = [
        p
        for p in list_images(ROOT / args.own_work_train)
        if p.name.startswith("tr_pos_")
        and p.stem not in used_stems
        and sha256_file(p) not in used_sha
    ]
    print(f"[INFO] Scanning {len(candidates)} unused tr_pos_* frames with {model_path.name}...")

    analyzed = []
    for idx, p in enumerate(candidates, 1):
        dets = run_detect(model, p, imgsz=imgsz, conf=0.08)
        work = [d for d in dets if d[1] >= args.draft_conf]
        overlap_pairs = 0
        for i in range(len(work)):
            for j in range(i + 1, len(work)):
                if box_iou_xywh(work[i][2:], work[j][2:]) >= 0.15:
                    overlap_pairs += 1
        apples = [d for d in dets if d[0] == 0]
        oranges = [d for d in dets if d[0] == 3]
        uncertain_apples = sum(1 for d in apples if 0.08 <= d[1] <= 0.48)
        uncertain_oranges = sum(1 for d in oranges if 0.08 <= d[1] <= 0.55)
        min_apple_area = min((d[4] * d[5] for d in apples), default=1.0)
        min_orange_area = min((d[4] * d[5] for d in oranges), default=1.0)
        med_area = median(d[4] * d[5] for d in work) if work else 1.0
        analyzed.append(
            {
                "path": p,
                "dets": dets,
                "count": len(work),
                "overlap_pairs": overlap_pairs,
                "apples": len(apples),
                "oranges": len(oranges),
                "uncertain_apples": uncertain_apples,
                "uncertain_oranges": uncertain_oranges,
                "min_apple_area": min_apple_area,
                "min_orange_area": min_orange_area,
                "med_area": med_area,
            }
        )
        if idx % 70 == 0 or idx == len(candidates):
            print(f"       Scanned {idx}/{len(candidates)}...")

    # Bucket D (12): Dense/overlapping scenes (>=4 fruits & overlaps)
    dense_pool = [x for x in analyzed if x["count"] >= 4 or x["overlap_pairs"] >= 2]
    dense_pool.sort(
        key=lambda x: (-x["count"], -x["overlap_pairs"], x["med_area"], x["path"].name)
    )

    # Bucket A (10): Hard apples (uncertain or small apples)
    apple_pool = [x for x in analyzed if x["apples"] >= 1]
    apple_pool.sort(
        key=lambda x: (
            -x["uncertain_apples"],
            x["min_apple_area"],
            -x["apples"],
            x["path"].name,
        )
    )

    # Bucket O (8): Hard oranges (uncertain or small oranges or apple+orange)
    orange_pool = [x for x in analyzed if x["oranges"] >= 1]
    orange_pool.sort(
        key=lambda x: (
            -x["uncertain_oranges"],
            -(1 if x["apples"] >= 1 else 0),
            x["min_orange_area"],
            x["path"].name,
        )
    )

    picked_stems: set[str] = set()
    picked_nums: list[int] = []
    selected = []
    selected.extend(pick_diverse(dense_pool, 12, picked_stems, picked_nums, "D"))
    selected.extend(pick_diverse(apple_pool, 10, picked_stems, picked_nums, "A"))
    selected.extend(pick_diverse(orange_pool, 8, picked_stems, picked_nums, "O"))

    if len(selected) < 30:
        rest = sorted(analyzed, key=lambda x: (-x["count"], x["med_area"], x["path"].name))
        selected.extend(
            pick_diverse(rest, 30 - len(selected), picked_stems, picked_nums, "F")
        )

    out_dir = ROOT / args.out_dir
    if out_dir.exists():
        shutil.rmtree(out_dir)
    img_dir = out_dir / "images"
    lbl_dir = out_dir / "labels"
    img_dir.mkdir(parents=True, exist_ok=True)
    lbl_dir.mkdir(parents=True, exist_ok=True)

    draft_counts: Counter[str] = Counter()
    for item in selected:
        p = item["path"]
        shutil.copy2(p, img_dir / p.name)
        lines = []
        for cid, sc, xc, yc, w, h in item["dets"]:
            if sc >= args.draft_conf:
                lines.append(f"{cid} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}")
                draft_counts[CLASSES[cid]] += 1
        (lbl_dir / f"{p.stem}.txt").write_text(
            ("\n".join(lines) + "\n") if lines else "", encoding="utf-8"
        )
    (lbl_dir / "labels.txt").write_text("\n".join(CLASSES) + "\n", encoding="utf-8")

    preview = ROOT / "runs/relabel_batch_exp5_30_preview.jpg"
    save_preview(selected, args.draft_conf, preview)

    buckets = Counter(item["bucket"] for item in selected)
    print(
        f"[DONE] Prepared {len(selected)} images in {args.out_dir} "
        f"(buckets={dict(buckets)}), draft boxes={dict(draft_counts)}"
    )
    print(f"       Preview: {preview.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
