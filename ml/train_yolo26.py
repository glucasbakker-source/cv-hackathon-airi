"""Train YOLO26 and verify its CPU ONNX export."""

import argparse
import hashlib
import random
import shutil
import tempfile
from collections import Counter
from pathlib import Path
from statistics import mean
from time import perf_counter

import albumentations as A
import numpy as np
import onnx
import torch
import yaml
from PIL import Image, ImageDraw, ImageOps
from ultralytics import YOLO
from ultralytics.models.yolo.detect import DetectionTrainer
from ultralytics.utils.metrics import box_iou

try:
    from ml.banned_images import load_banned_tokens, matched_banned_token
except ImportError:
    from banned_images import load_banned_tokens, matched_banned_token

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ("apple", "banana", "pear", "orange")
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
SEED = 42
NMS_IOU = 0.60
EXPORT_CONF = 0.001
TRAIN_ARGS = {
    "seed": SEED, "deterministic": True, "optimizer": "AdamW", "lrf": 0.05,
    "hsv_h": 0.012, "hsv_s": 0.45, "hsv_v": 0.60, "degrees": 15.0,
    "mosaic": 0.6, "cutmix": 0.15, "mixup": 0.0, "copy_paste": 0.0,
    "close_mosaic": 10, "nms": True, "iou": NMS_IOU, "val": True,
}


def augmentations(compression=False):
    transforms = [
        A.RandomBrightnessContrast(brightness_limit=0.20, contrast_limit=0.20, p=0.25),
        A.RandomShadow(p=0.15),
        A.CoarseDropout(num_holes_range=(1, 4), hole_height_range=(0.04, 0.15),
                        hole_width_range=(0.04, 0.15), p=0.25),
        A.Blur(blur_limit=(3, 5), p=0.10),
        A.GaussNoise(std_range=(0.02, 0.08), p=0.12),
    ]
    if compression:
        transforms.append(A.ImageCompression(quality_range=(55, 90), p=0.20))
    return transforms


def smoke_images(root):
    rng = random.Random(SEED)
    colors = ("tomato", "gold", "yellowgreen", "darkorange")
    for split, count in (("own_train", 8), ("own_val", 3)):
        for directory in ("images", "labels"):
            (root / split / directory).mkdir(parents=True, exist_ok=True)
        for index in range(count):
            image = Image.new("RGB", (192, 160), tuple(rng.randrange(45, 110) for _ in range(3)))
            class_id = index % len(CLASSES)
            x, y = rng.randint(38, 85), rng.randint(25, 75)
            w, h = (63, 34) if class_id == 1 else (48, 52)
            label = ""
            if index != count - 1:
                ImageDraw.Draw(image).ellipse((x, y, x + w, y + h), fill=colors[class_id])
                label = f"{class_id} {(x + w / 2) / 192:.8f} {(y + h / 2) / 160:.8f} {w / 192:.8f} {h / 160:.8f}\n"
            stem = f"{split}_{index:02d}"
            image.save(root / split / "images" / f"{stem}.png")
            (root / split / "labels" / f"{stem}.txt").write_text(label, encoding="utf-8")


def image_files(root):
    return sorted(path for path in (root / "images").rglob("*")
                  if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS)


def stage_data(config, run):
    """Stage the declared splits and reuse only their image/label pairs."""
    roots = {key: (ROOT / config[key]).resolve() for key in ("own_val", "own_train", "open_pool")}
    extra_names = []
    for index, value in enumerate(config.get("extra_open_pools", []), 1):
        name = f"extra_open_{index}"
        roots[name] = (ROOT / value).resolve()
        extra_names.append(name)
    for name, root in roots.items():
        if any(root.is_relative_to(other) for key, other in roots.items() if key != name):
            raise ValueError(f"Dataset directories must be disjoint: {root}")
    validation_hashes = set()
    banned_tokens = load_banned_tokens()
    excluded = set(config.get("excluded_training_stems", ()))
    for name, root in roots.items():
        sources = [path for path in image_files(root) if name == "own_val" or path.stem not in excluded]
        if not sources:
            raise ValueError(f"No images for {name} in {root / 'images'}")
        destination = run / "dataset" / name
        for image in sources:
            banned_hit = matched_banned_token(image, tokens=banned_tokens)
            if banned_hit is not None:
                raise ValueError(
                    f"Banned image detected in {name} (matched '{banned_hit}' in configs/banned_images.txt): {image}"
                )
            relative = image.relative_to(root / "images")
            label = root / "labels" / relative.with_suffix(".txt")
            if not image.resolve().is_relative_to(root) or not label.resolve().is_relative_to(root):
                raise ValueError(f"Image/label pair points outside {name}: {image}")
            if not label.is_file():
                raise ValueError(f"Missing label (use an empty file for background): {label}")
            digest = hashlib.sha256(image.read_bytes()).digest()
            if name == "own_val":
                validation_hashes.add(digest)
            elif digest in validation_hashes:
                raise ValueError(f"Training image is a duplicate of own_val: {image}")
            for source, target in ((image, destination / "images" / relative),
                                   (label, destination / "labels" / relative.with_suffix(".txt"))):
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
    return [run / "dataset" / name for name in extra_names]


def stage2_open_images(open_pool, extra_pools, positive_limit):
    negatives, positives = [], []
    for pool in [open_pool, *extra_pools]:
        for image in image_files(pool):
            label = pool / "labels" / image.relative_to(pool / "images").with_suffix(".txt")
            rows = label.read_text(encoding="utf-8").split()
            if not rows:
                negatives.append(image)
            elif pool != open_pool:
                # Keep all labels on mixed frames while balancing the three replay classes.
                classes = {int(cls) for cls in rows[::5]} & {1, 2, 3}
                if classes:
                    positives.append((image, classes))

    random.Random(SEED).shuffle(positives)
    selected, class_counts = [], dict.fromkeys((1, 2, 3), 0)
    while positives and len(selected) < positive_limit:
        index = min(range(len(positives)), key=lambda i: min(class_counts[cls] for cls in positives[i][1]))
        image, classes = positives.pop(index)
        selected.append(image)
        for cls in classes:
            class_counts[cls] += 1
    print(f"Stage 2 open replay: {len(selected)} positives {class_counts}, {len(negatives)} hard negatives")
    return [*selected, *negatives]


def dataset_yaml(run, name, train, val):
    path = run / f"{name}.yaml"
    path.write_text(yaml.safe_dump({"train": [p.as_posix() for p in train],
                                    "val": val.as_posix(), "names": list(CLASSES)}), encoding="utf-8")
    return path


def champion_train_list(run, own_train, open_pools, own_repeats, pear_repeats):
    samples, totals = [], Counter()
    for pool in (own_train, *open_pools):
        domain = "own" if pool == own_train else "open"
        for image in image_files(pool):
            label = pool / "labels" / image.relative_to(pool / "images").with_suffix(".txt")
            classes = [int(row.split()[0]) for row in label.read_text(encoding="utf-8").splitlines() if row.strip()]
            repeats = own_repeats if domain == "own" else (pear_repeats if 2 in classes else 1)
            samples.extend([image] * repeats)
            totals[domain] += repeats
            totals["empty"] += repeats * (not classes)
            for class_id in classes:
                totals[CLASSES[class_id]] += repeats
    manifest = run / "champion_train_images.txt"
    manifest.write_text("\n".join(path.as_posix() for path in samples) + "\n", encoding="utf-8")
    print(f"Epoch composition ({len(samples)} samples): {dict(totals)}; "
          f"open={totals['open'] / len(samples):.1%}, empty={totals['empty'] / len(samples):.1%}")
    return manifest


class ChampionTrainer(DetectionTrainer):
    def _build_train_pipeline(self):
        if self.batch_size < 4:
            raise RuntimeError("CUDA memory exhausted at the minimum Exp 3 batch size of 4")
        super()._build_train_pipeline()


def train_stage(weights, run, name, data, epochs, lr0, device, imgsz, batch, workers, recipe=None):
    model = YOLO(weights, task="detect")
    options = TRAIN_ARGS | (recipe or {})
    metrics = model.train(
        **options, data=str(data), epochs=epochs, lr0=lr0, device=device,
        imgsz=imgsz, batch=batch, workers=workers, augmentations=augmentations(compression=recipe is not None),
        project=str(run), name=name, plots=False,
        trainer=ChampionTrainer if recipe is not None else None,
    )
    best = Path(model.trainer.best)
    if not best.is_file():
        raise RuntimeError(f"No best checkpoint from {name}: {best}")
    return best, metrics.results_dict["fitness"]


def check_boxes(pt, exported):
    if len(pt) != len(exported):
        raise RuntimeError(f"Parity failed: {len(pt)} PyTorch vs {len(exported)} ONNX detections")
    unmatched = list(range(len(exported)))
    ious = box_iou(pt.xyxy, exported.xyxy)
    for index in range(len(pt)):
        compatible = [other for other in unmatched if pt.cls[index] == exported.cls[other]]
        best = max(compatible, key=lambda other: float(ious[index, other]), default=None)
        if best is None or ious[index, best] < 0.98 or abs(pt.conf[index] - exported.conf[best]) > 0.005:
            raise RuntimeError(f"Parity failed: unmatched PyTorch detection {index}")
        unmatched.remove(best)


def check_export(checkpoint, exported, paths, imgsz, agnostic):
    pt, runtime = (YOLO(path, task="detect") for path in (checkpoint, exported))
    options = {"imgsz": imgsz, "nms": True, "iou": NMS_IOU, "agnostic_nms": agnostic,
               "device": "cpu", "rect": False, "verbose": False}
    images = []
    for path in paths:
        with Image.open(path) as source:
            images.append(ImageOps.exif_transpose(source).convert("RGB"))

    # Select a populated comparison threshold from the three validation predictions.
    floor_results = [pt.predict(image, conf=EXPORT_CONF, **options)[0] for image in images]
    peak = max((float(result.boxes.conf.max()) for result in floor_results if len(result.boxes)), default=0.0)
    if not peak:
        raise RuntimeError("Parity could not be checked: no detections on the three frames at the export threshold")
    conf = max(EXPORT_CONF, min(0.25, 0.95 * peak))
    for _ in range(2):
        runtime.predict(images[0], conf=conf, **options)

    timings, detections = [], 0
    for image in images:
        reference = pt.predict(image, conf=conf, **options)[0]
        start = perf_counter()
        actual = runtime.predict(image, conf=conf, **options)[0]
        timings.append((perf_counter() - start) * 1000)
        check_boxes(reference.boxes, actual.boxes)
        detections += len(actual.boxes)
    print(f"PT/ONNX parity: {len(images)} frames, {detections} matched detections at conf={conf:.6f}")
    print(f"ONNX CPU: mean {mean(timings):.1f} ms/image after 2 warmups (preprocessing through postprocessing)")


def export_checkpoint(checkpoint, own_val, imgsz, agnostic):
    frames = random.Random(SEED).sample(image_files(own_val), 3)
    exported = Path(YOLO(checkpoint, task="detect").export(
        format="onnx", imgsz=imgsz, device="cpu", simplify=True, nms=True, iou=NMS_IOU,
        agnostic_nms=agnostic, conf=EXPORT_CONF,
    ))
    graph = onnx.load(exported)
    onnx.checker.check_model(graph)
    if not any(node.op_type == "NonMaxSuppression" for node in graph.graph.node):
        raise RuntimeError("Expected an embedded ONNX NonMaxSuppression node")
    # Ultralytics omits these fixed graph parameters from its export metadata.
    for key, value in (("nms_iou", NMS_IOU), ("nms_conf_floor", EXPORT_CONF), ("agnostic_nms", agnostic)):
        item = graph.metadata_props.add()
        item.key, item.value = key, str(value)
    onnx.save(graph, exported)
    check_export(checkpoint, exported, frames, imgsz, agnostic)
    return exported


def starter_weights(value, config):
    requested = Path(value)
    if requested.is_file():
        return requested.resolve()
    if requested.name != value:
        raise FileNotFoundError(requested)
    for path in (Path(config["weights_cache"]) / value, ROOT / value, ROOT / "models" / value):
        if path.is_file():
            return path
    return ROOT / "models" / value  # Ultralytics downloads official assets on first use.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "configs" / "train.yaml")
    parser.add_argument("--weights")
    parser.add_argument("--device", type=int, default=0, help="CUDA device index")
    parser.add_argument("--out-onnx", type=Path)
    parser.add_argument("--batch", type=int, choices=(4, 8))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--smoke-test", action="store_true", help="Train for one synthetic epoch, export inside runs/")
    mode.add_argument("--export-checkpoint", type=Path, help="Verify and export an existing trained checkpoint")
    args = parser.parse_args()
    config = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    champion = config.get("champion")
    if not args.export_checkpoint and (not torch.cuda.is_available() or not 0 <= args.device < torch.cuda.device_count()):
        parser.error("the requested CUDA device is unavailable")
    output = (args.out_onnx or ROOT / config.get("out_onnx", "models/best.onnx")).resolve()
    if output.suffix.lower() != ".onnx" or output.is_relative_to((ROOT / "data" / "own_val").resolve()):
        parser.error("--out-onnx must be an ONNX path outside own_val")
    np.random.seed(SEED)
    if args.export_checkpoint:
        checkpoint, own_val, imgsz = args.export_checkpoint.resolve(), ROOT / config["own_val"], config["imgsz"]
    else:
        print(f"Training on {torch.cuda.get_device_name(args.device)} (PyTorch {torch.__version__}, CUDA {torch.version.cuda})")
        base = ROOT / "runs" / "train-pipeline"
        base.mkdir(parents=True, exist_ok=True)
        prefix = "smoke-" if args.smoke_test else "exp3-" if champion else "train-"
        run = Path(tempfile.mkdtemp(prefix=prefix, dir=base))
        data = run / "dataset"
        own_train, own_val = data / "own_train", data / "own_val"
        weights = starter_weights(args.weights or config.get("weights", "yolo26s.pt"), config)
        print(f"Training run directory: {run}")

    if args.smoke_test:
        smoke_images(data)
        imgsz = 160
        dataset = dataset_yaml(run, "smoke", [own_train / "images"], own_val / "images")
        checkpoint, _ = train_stage(weights, run, "smoke", dataset, 1, 0.001, args.device, imgsz, 4, 0)
    elif not args.export_checkpoint:
        extra_pools = stage_data(config, run)
        imgsz = config["imgsz"]
        common = (args.device, imgsz, args.batch or config["batch"], config["workers"])
        repeats = config["own_train_repeats"]
        if champion:
            recipe = champion.copy()
            epochs, lr0 = recipe.pop("epochs"), recipe.pop("lr0")
            train = champion_train_list(run, own_train, [data / "open_pool", *extra_pools],
                                        repeats, config["open_pear_repeats"])
            dataset = dataset_yaml(run, "champion", [train], own_val / "images")
            checkpoint, _ = train_stage(weights, run, "champion", dataset, epochs, lr0, *common, recipe=recipe)
        else:
            checkpoint = train_two_stages(config, run, data, weights, own_train, own_val, extra_pools, common, repeats)

    exported = export_checkpoint(checkpoint, own_val, imgsz, agnostic=bool(champion) and not args.smoke_test)
    if not args.smoke_test:
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as handle:
            pending = Path(handle.name)
        try:
            shutil.copyfile(exported, pending)
            exported = pending.replace(output)
        finally:
            pending.unlink(missing_ok=True)
    print(f"Selected checkpoint: {checkpoint}")
    print(f"Verified ONNX: {exported}")


def train_two_stages(config, run, data, weights, own_train, own_val, extra_pools, common, repeats):
    stage2_repeats = config.get("stage2_own_train_repeats", 1)
    positive_limit = config.get("stage2_extra_positive_limit", 200)
    if min(repeats, stage2_repeats) < 1 or positive_limit < 0:
        raise ValueError("Training repetitions must be positive and the Stage 2 positive limit non-negative")
    open_pool = data / "open_pool"
    first_train = [own_train / "images"] * repeats + [pool / "images" for pool in (open_pool, *extra_pools)]
    first = dataset_yaml(run, "stage1", first_train, own_val / "images")
    second_train = [own_train / "images"] * stage2_repeats
    if extra_pools:
        replay = stage2_open_images(open_pool, extra_pools, positive_limit)
        if replay:
            replay_file = run / "stage2_open_images.txt"
            replay_file.write_text("\n".join(path.as_posix() for path in replay) + "\n", encoding="utf-8")
            second_train.append(replay_file)
    second = dataset_yaml(run, "stage2", second_train, own_val / "images")
    first_best, first_fitness = train_stage(weights, run, "stage1", first, config["stage1_epochs"], 0.001, *common)
    second_best, second_fitness = train_stage(first_best, run, "stage2", second, config["stage2_epochs"], 0.0003, *common)
    checkpoint = second_best if second_fitness >= first_fitness else first_best
    print(f"own_val fitness: stage1={first_fitness:.5f}, stage2={second_fitness:.5f}; selected {checkpoint}")
    return checkpoint


if __name__ == "__main__":
    main()
