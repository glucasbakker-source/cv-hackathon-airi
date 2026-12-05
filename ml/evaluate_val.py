"""Evaluate an exported YOLO26 detector on the isolated own_val split."""

import argparse
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from statistics import mean
from time import perf_counter

import numpy as np
import torch
from audit_dataset import parse_yolo_label
from onnx_input import onnx_imgsz
from PIL import Image, ImageDraw, ImageFont, ImageOps
from ultralytics import YOLO
from ultralytics.models.yolo.detect import DetectionValidator
from ultralytics.utils.metrics import box_iou

ROOT = Path(__file__).resolve().parents[1]
OWN_VAL = ROOT / "data" / "own_val"
CLASSES = ("apple", "banana", "pear", "orange")
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
MATCH_IOU = 0.50
AP_CONF = 0.001
F1_PLATEAU = 0.005
PREDICT_ARGS = {"iou": 0.60, "nms": True, "rect": False, "device": "cpu", "verbose": False}


@dataclass
class Frame:
    path: Path
    truth: torch.Tensor  # xyxy, class
    predictions: torch.Tensor  # xyxy, conf, class, in confidence order
    iou: np.ndarray  # ground truth × predictions


def load_rgb(path):
    with Image.open(path) as image:
        return ImageOps.exif_transpose(image).convert("RGB")


def targets(path, width, height):
    errors, warnings = [], []
    boxes = parse_yolo_label(path, len(CLASSES), errors, warnings)
    if errors or warnings:
        raise ValueError("\n".join(errors + warnings))
    return torch.tensor([
        (max(0, record.x - record.w / 2) * width, max(0, record.y - record.h / 2) * height,
         min(1, record.x + record.w / 2) * width, min(1, record.y + record.h / 2) * height, record.class_id)
        for record in boxes
    ], dtype=torch.float32).reshape(-1, 5)


def collect_frames(model, root, report_dir, imgsz):
    validator = DetectionValidator(save_dir=report_dir, args={"task": "detect", "plots": False})
    expected_names = dict(enumerate(CLASSES))
    validator.metrics.names = expected_names
    paths = sorted(path for path in (root / "images").rglob("*") if path.suffix.lower() in IMAGE_EXTENSIONS)
    if len(paths) != 120:
        raise ValueError(f"Expected 120 own_val images, found {len(paths)} in {root}")
    frames = []
    for path in paths:
        image = load_rgb(path)
        label = root / "labels" / path.relative_to(root / "images").with_suffix(".txt")
        truth = targets(label, *image.size)
        result = model.predict(image, imgsz=imgsz, conf=AP_CONF, **PREDICT_ARGS)[0]
        if result.names != expected_names:
            raise ValueError(f"Expected {expected_names}, got {result.names}")
        predictions = result.boxes.data.cpu()
        predictions = predictions[torch.argsort(predictions[:, 4], descending=True, stable=True)]
        iou = box_iou(truth[:, :4], predictions[:, :4])
        # Use the same assignment and AP accumulator as Ultralytics DetectionValidator.
        correct = validator.match_predictions(predictions[:, 5], truth[:, 4], iou).numpy()
        truth_classes = truth[:, 4].numpy()
        validator.metrics.update_stats({
            "tp": correct, "conf": predictions[:, 4].numpy(), "pred_cls": predictions[:, 5].numpy(),
            "target_cls": truth_classes, "target_img": np.unique(truth_classes), "im_name": str(path),
        })
        frames.append(Frame(path, truth, predictions, iou.numpy()))
    validator.metrics.process()
    empty = sum(not len(frame.truth) for frame in frames)
    if empty != 43:
        raise ValueError(f"Expected 43 empty own_val images, found {empty}")
    return frames, float(validator.metrics.box.map50), float(validator.metrics.box.map)


def matches(frame, conf):
    """Match each prediction to the best available same-class GT in confidence order."""
    kept = np.flatnonzero(frame.predictions[:, 4].numpy() > conf)
    truth_classes = frame.truth[:, 4].numpy()
    pred_classes = frame.predictions[:, 5].numpy()
    unmatched = np.ones(len(truth_classes), dtype=bool)
    true_positives, false_positives = [], []
    for pred in kept:
        candidates = np.flatnonzero(unmatched & (truth_classes == pred_classes[pred]) & (frame.iou[:, pred] >= MATCH_IOU))
        if len(candidates):
            target = candidates[frame.iou[candidates, pred].argmax()]
            unmatched[target] = False
            true_positives.append(pred)
        else:
            false_positives.append(pred)
    return kept, true_positives, false_positives, np.flatnonzero(unmatched)


def counts(classes):
    return np.bincount(classes.astype(int), minlength=len(CLASSES))


def threshold_metrics(frames, conf):
    tp, fp, fn, count_error = (np.zeros(len(CLASSES), dtype=int) for _ in range(4))
    empty_fp = np.zeros(len(CLASSES), dtype=int)
    empty_images_with_fp = 0
    total_error = 0
    for frame in frames:
        kept, correct, extra, missing = matches(frame, conf)
        pred = frame.predictions[:, 5].numpy()
        truth = frame.truth[:, 4].numpy()
        tp += counts(pred[correct])
        fp += counts(pred[extra])
        fn += counts(truth[missing])
        count_error += np.abs(counts(pred[kept]) - counts(truth))
        total_error += abs(len(kept) - len(truth))
        if not len(truth):
            empty_fp += counts(pred[kept])
            empty_images_with_fp += bool(len(kept))

    per_class = {}
    for index, name in enumerate(CLASSES):
        t, p, n = map(int, (tp[index], fp[index], fn[index]))
        per_class[name] = {
            "precision": t / (t + p) if t + p else 0.0,
            "recall": t / (t + n) if t + n else 0.0,
            "f1": 2 * t / (2 * t + p + n) if t + p + n else 0.0,
            "tp": t, "fp": p, "fn": n, "count_mae": float(count_error[index] / len(frames)),
            "empty_fp": int(empty_fp[index]),
        }
    return {
        "conf": conf, "per_class": per_class,
        "macro_f1": mean(item["f1"] for item in per_class.values()),
        "per_class_mae": float(count_error.sum() / (len(frames) * len(CLASSES))),
        "total_count_mae": total_error / len(frames),
        "empty_fp": int(empty_fp.sum()), "empty_images_with_fp": empty_images_with_fp,
    }


def select_thresholds(sweep):
    peak_index = max(range(len(sweep)), key=lambda i: (sweep[i]["macro_f1"], sweep[i]["conf"]))
    peak = sweep[peak_index]["macro_f1"]
    minimum = peak - F1_PLATEAU
    left = next((i + 1 for i in range(peak_index - 1, -1, -1) if sweep[i]["macro_f1"] < minimum), 0)
    right = next((i for i in range(peak_index + 1, len(sweep)) if sweep[i]["macro_f1"] < minimum), len(sweep))
    plateau = sweep[left:right]
    best = min(plateau, key=lambda row: (row["total_count_mae"], row["empty_fp"], -row["conf"]))
    per_class = {}
    for name in CLASSES:
        def rank(row, name=name):
            metrics = row["per_class"][name]
            return -metrics["f1"], metrics["count_mae"], metrics["empty_fp"], -row["conf"]

        row = min(sweep, key=rank)
        per_class[name] = {"conf": row["conf"], **row["per_class"][name]}
    return best, per_class, peak, [plateau[0]["conf"], plateau[-1]["conf"]]


def error_reason(overlaps, classes, class_id, collision, fallback):
    same_class = overlaps[classes == class_id]
    if np.any(same_class >= MATCH_IOU):
        return collision
    if np.any(overlaps >= MATCH_IOU):
        return "wrong class"
    if np.any(same_class >= 0.10):
        return "IoU below 0.50"
    return fallback


def render_error(frame, kept, fp, fn, destination, conf):
    image = load_rgb(frame.path)
    font = ImageFont.load_default(size=max(16, image.width // 50))
    line_height = font.size + 6
    canvas = Image.new("RGB", (image.width, image.height + line_height * (len(fp) + len(fn) + 2)), "#161616")
    canvas.paste(image)
    draw = ImageDraw.Draw(canvas)
    truth_classes = frame.truth[:, 4].numpy()
    pred_classes = frame.predictions[:, 5].numpy()
    issues = []
    for index, row in enumerate(frame.truth.tolist()):
        box, class_id = tuple(row[:4]), int(row[4])
        label = f"GT {CLASSES[class_id]}"
        if index in fn:
            reason = error_reason(frame.iou[index, kept], pred_classes[kept], class_id,
                                  "prediction matched to another GT", "missed at conf*")
            label = f"FN{len(issues) + 1} {CLASSES[class_id]}"
            issues.append(f"{label}: {reason}")
        draw_box(draw, box, label, "#148327", font, image.size, above=True)
    for index in kept:
        *box, score, class_value = frame.predictions[index].tolist()
        class_id = int(class_value)
        label = f"Pred {CLASSES[class_id]} {score:.2f}"
        if index in fp:
            reason = error_reason(frame.iou[:, index], truth_classes, class_id, "duplicate detection", "background")
            label = f"FP{len(issues) + 1} {CLASSES[class_id]} {score:.2f}"
            issues.append(f"{label}: {reason}")
        draw_box(draw, box, label, "#c51d24", font, image.size, above=False)
    heading = f"{frame.path.name} | conf {conf:.2f} | {len(fp)} FP, {len(fn)} FN"
    for index, line in enumerate([heading, *issues]):
        color = "#ff7777" if line.startswith("FP") else "#79e687" if line.startswith("FN") else "white"
        draw.text((8, image.height + 4 + index * line_height), line, font=font, fill=color)
    canvas.save(destination, quality=92)
    return issues


def draw_box(draw, box, label, color, font, image_size, *, above):
    draw.rectangle(box, outline=color, width=6 if above else 3)
    width, height = image_size
    x = max(1, min(box[0], width - draw.textlength(label, font=font) - 3))
    edge_y = box[1] if above else box[3]
    y = max(1, min(edge_y - font.size, height - font.size - 3))
    draw.text((x, y), label, font=font, fill=color, stroke_width=2, stroke_fill="white")


def save_errors(frames, conf, directory):
    cases = []
    for frame in frames:
        kept, _, fp, fn = matches(frame, conf)
        if len(fp) + len(fn):
            rank = (len(fp) + len(fn), abs(len(fp) - len(fn)), sum(frame.predictions[fp, 4].tolist()))
            cases.append((rank, frame, kept, fp, fn))
    cases.sort(key=lambda case: case[0], reverse=True)
    selected = list(range(min(len(cases), 6)))
    # Include both failure modes when present, even if one dominates the worst images.
    for mode in (3, 4):
        if not any(len(cases[index][mode]) for index in selected):
            replacement = next((index for index, case in enumerate(cases) if len(case[mode])), None)
            if replacement is not None:
                selected[-1] = replacement

    directory.mkdir(parents=True, exist_ok=True)
    outputs = []
    for number, case_index in enumerate(selected, 1):
        _, frame, kept, fp, fn = cases[case_index]
        destination = directory / f"error_{number:02d}.jpg"
        issues = render_error(frame, kept, fp, fn, destination, conf)
        outputs.append({"image": frame.path.name, "visualization": str(destination), "issues": issues})
    return outputs


def measure_cpu(model, frames, conf, imgsz):
    paths = frames[::4]  # evenly spaced subset of the sorted 120-image split
    first = load_rgb(paths[0].path)
    for _ in range(2):
        model.predict(first, imgsz=imgsz, conf=conf, **PREDICT_ARGS)
    timings = []
    for frame in paths:
        image = load_rgb(frame.path)
        start = perf_counter()
        model.predict(image, imgsz=imgsz, conf=conf, **PREDICT_ARGS)
        timings.append(1000 * (perf_counter() - start))
    return {"mean_ms": mean(timings), "images": len(timings), "warmups": 2, "includes_decode": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--out-json", required=True, type=Path)
    parser.add_argument("--error-dir", required=True, type=Path)
    args = parser.parse_args()
    if args.model.suffix.lower() != ".onnx" or not args.model.is_file():
        parser.error("--model must be an existing ONNX file")
    if any(path.resolve().is_relative_to(OWN_VAL.resolve()) for path in (args.out_json, args.error_dir)):
        parser.error("report and visualizations must be outside own_val")

    imgsz = onnx_imgsz(args.model)
    frames, map50, map50_95 = collect_frames(YOLO(args.model, task="detect"), OWN_VAL, args.out_json.parent, imgsz)
    sweep = [threshold_metrics(frames, i / 100) for i in range(20, 66)]
    best, per_class, peak, plateau = select_thresholds(sweep)
    with args.model.open("rb") as weights:
        digest = hashlib.file_digest(weights, "sha256").hexdigest()
    report = {
        "model": str(args.model), "model_sha256": digest, "dataset": str(OWN_VAL.relative_to(ROOT)),
        "images": len(frames), "empty_images": 43, "imgsz": imgsz,
        "match_iou": MATCH_IOU, "nms_iou": PREDICT_ARGS["iou"],
        "ap_conf_floor": AP_CONF, "map50": map50, "map50_95": map50_95,
        "selection_order": ["contiguous plateau within 0.005 of peak macro_f1", "min total_count_mae",
                            "min empty_fp", "max conf"],
        "peak_macro_f1": peak, "plateau_conf_range": plateau, "best": best,
        "per_class_optimal": per_class, "sweep": sweep,
        "cpu_latency": measure_cpu(YOLO(args.model, task="detect"), frames, best["conf"], imgsz),
        "error_examples": save_errors(frames, best["conf"], args.error_dir),
    }
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("map50", "map50_95", "best", "per_class_optimal", "cpu_latency")}, indent=2))


if __name__ == "__main__":
    main()
