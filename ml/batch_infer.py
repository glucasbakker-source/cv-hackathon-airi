"""Run a frozen YOLO26 ONNX detector on a folder and export predictions."""

import argparse
import ast
import csv
import json
import tempfile
from collections import Counter
from pathlib import Path
from time import perf_counter

import onnx
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ("apple", "banana", "pear", "orange")
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
NMS_IOU = 0.60


def validate_model(path, conf):
    if path.suffix.lower() != ".onnx" or not path.is_file():
        raise ValueError(f"Expected a local ONNX file: {path}")
    graph = onnx.load(path, load_external_data=False)
    metadata = {item.key: item.value for item in graph.metadata_props}
    args = ast.literal_eval(metadata.get("args", "{}"))
    if args.get("nms") is not True or not any(node.op_type == "NonMaxSuppression" for node in graph.graph.node):
        raise ValueError("Use a YOLO26 ONNX model exported with nms=True")
    if float(metadata.get("nms_iou", args.get("iou", -1))) != NMS_IOU:
        raise ValueError(f"Use an ONNX model exported with iou={NMS_IOU}")
    floor = metadata.get("nms_conf_floor", args.get("conf"))
    if floor is None or conf < float(floor):
        raise ValueError(f"--conf must be at least the export threshold ({floor})")
    names = ast.literal_eval(metadata.get("names", "{}"))
    if names != dict(enumerate(CLASSES)):
        raise ValueError(f"Expected these classes in order: {CLASSES}")


def save_image_result(result, relative, image_id, output, label_name):
    label_lines, annotations = [], []
    counts = dict.fromkeys(CLASSES, 0)
    boxes = result.boxes.cpu()
    for class_id, score, xyxy, xywhn in zip(
        boxes.cls.tolist(), boxes.conf.tolist(), boxes.xyxy.tolist(), boxes.xywhn.tolist(), strict=True
    ):
        class_id = int(class_id)
        counts[CLASSES[class_id]] += 1
        x1, y1, x2, y2 = xyxy
        annotations.append({"image_id": image_id, "category_id": class_id + 1,
                            "bbox": [x1, y1, x2 - x1, y2 - y1], "score": score})
        coords = " ".join(f"{value:.8f}" for value in xywhn)
        label_lines.append(f"{class_id} {coords} {score:.8f}\n")

    label = output / "labels" / relative.parent / label_name
    label.parent.mkdir(parents=True, exist_ok=True)
    label.write_text("".join(label_lines), encoding="utf-8")
    preview = output / "visualizations" / relative
    preview.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(result.plot()[:, :, ::-1]).save(preview)
    return annotations, counts


def run_batch(images_dir, paths, model_path, conf, output):
    # Keep Pillow's opener before Ultralytics patches it to install HEIF support on decode errors.
    open_image = Image.open
    from ultralytics import YOLO

    model = YOLO(model_path, task="detect")
    coco = {"info": {"conf": conf, "nms_iou": NMS_IOU}, "images": [], "annotations": [],
            "categories": [{"id": index, "name": name} for index, name in enumerate(CLASSES, 1)], "errors": []}
    columns = ["file_name", "width", "height", "conf", "latency_ms", "total_objects", *CLASSES, "error"]
    relative_paths = [path.relative_to(images_dir) for path in paths]
    label_names = Counter(relative.with_suffix(".txt").as_posix().casefold() for relative in relative_paths)

    with (output / "summary.csv").open("w", newline="", encoding="utf-8") as handle:
        csv_writer = csv.DictWriter(handle, fieldnames=columns)
        csv_writer.writeheader()
        for image_id, (path, relative) in enumerate(zip(paths, relative_paths, strict=True), 1):
            file_name = relative.as_posix()
            try:
                with open_image(path) as source:
                    image = ImageOps.exif_transpose(source).convert("RGB")
            except (OSError, Image.DecompressionBombError) as error:
                print(f"Skipped unreadable image {file_name}: {error}")
                record = {"file_name": file_name, "error": str(error)}
                coco["errors"].append(record)
                csv_writer.writerow({**record, "conf": conf})
                continue

            start = perf_counter()
            result = model.predict(image, device="cpu", conf=conf, iou=NMS_IOU, nms=True, rect=False, verbose=False)[0]
            latency = (perf_counter() - start) * 1000
            label_path = relative.with_suffix(".txt")
            # A numeric prefix guarantees distinct paths even if a source name already ends in '.jpg'.
            label_name = label_path.name
            if label_names[label_path.as_posix().casefold()] > 1:
                label_name = f"{image_id}-{label_name}"
                while (relative.parent / label_name).as_posix().casefold() in label_names:
                    label_name = f"{image_id}-{label_name}"
            annotations, counts = save_image_result(result, relative, image_id, output, label_name)
            label_names[(relative.parent / label_name).as_posix().casefold()] += 1
            size = {"width": image.width, "height": image.height}
            coco["images"].append({"id": image_id, "file_name": file_name, **size,
                                   "yolo_label": (Path("labels") / relative.parent / label_name).as_posix()})
            for annotation in annotations:
                annotation["id"] = len(coco["annotations"]) + 1
                coco["annotations"].append(annotation)
            csv_writer.writerow({"file_name": file_name, **size, "conf": conf, "latency_ms": round(latency, 2),
                                 "total_objects": len(annotations), **counts})

    (output / "predictions.json").write_text(json.dumps(coco, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Processed {len(coco['images'])}/{len(paths)} images, {len(coco['annotations'])} detections in {output}")
    return int(bool(coco["errors"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", type=Path, help="Input folder, including subfolders")
    parser.add_argument("--model", type=Path, default=ROOT / "models" / "best.onnx")
    parser.add_argument("--conf", type=float, required=True, help="Frozen confidence threshold")
    parser.add_argument("--output", type=Path, help="Output directory (defaults to a new folder under runs/batch-infer)")
    args = parser.parse_args()
    images_dir = args.images.resolve()
    if not images_dir.is_dir():
        parser.error(f"image directory not found: {images_dir}")
    if not 0 <= args.conf <= 1:
        parser.error("--conf must be in [0, 1]")
    try:
        validate_model(args.model.resolve(), args.conf)
    except ValueError as error:
        parser.error(str(error))

    output = args.output.resolve() if args.output else ROOT / "runs" / "batch-infer"
    if output.is_relative_to(images_dir) or images_dir.is_relative_to(output):
        parser.error("input and output directories must be disjoint")
    paths = sorted(path for path in images_dir.rglob("*") if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS)
    if not paths:
        parser.error(f"no supported images in {images_dir}")
    if args.output and output.exists() and (not output.is_dir() or any(output.iterdir())):
        parser.error("--output must be a new or empty directory")
    output.mkdir(parents=True, exist_ok=True)
    if not args.output:
        output = Path(tempfile.mkdtemp(prefix="batch-", dir=output))
    return run_batch(images_dir, paths, args.model.resolve(), args.conf, output)


if __name__ == "__main__":
    raise SystemExit(main())
