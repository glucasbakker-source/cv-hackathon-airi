"""Build a train-only Open Images V7 pool from the public validation/test boxes."""

import argparse
import csv
import hashlib
import random
import re
import shutil
import tempfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from PIL import Image

DATA = Path(__file__).resolve().parents[1] / "data"
POOL = DATA / "open_pool"
SPLITS = ("validation", "test")
BOXES_URL = "https://storage.googleapis.com/openimages/v5/{split}-annotations-bbox.csv"
JPEG_URL = "https://s3.amazonaws.com/open-images-dataset/{split}/{image_id}.jpg"
TARGETS = {"/m/014j1m": 0, "/m/09qck": 1, "/m/061_f": 2, "/m/0cyhj_": 3}
CLASSES = ("apple", "banana", "pear", "orange")
QUOTAS = dict(enumerate((100, 100, 350, 60)))
FRUIT = "/m/02xwb"
DISTRACTORS = {"/m/09k_b", "/m/0hqkz", "/m/07j87", "/m/02jvh9", "/m/04dr76w"}
NEGATIVE_QUOTAS = {"depiction": 40, "distractor": 80}


class UnsupportedImage(OSError):
    """The source object has a .jpg name but contains a different format."""


@dataclass(frozen=True)
class Sample:
    split: str
    image_id: str
    boxes: tuple[tuple[int, float, float, float, float], ...] = ()
    negative: str = ""

    @property
    def classes(self):
        return {box[0] for box in self.boxes}


def download(url, destination, validate=None):
    for attempt in range(3):
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
            temporary = Path(handle.name)
        try:
            with urlopen(url, timeout=30) as response, temporary.open("wb") as output:
                shutil.copyfileobj(response, output)
                content_length = response.headers.get("Content-Length")
            if content_length and temporary.stat().st_size != int(content_length):
                raise OSError("incomplete download")
            if validate is not None:
                validate(temporary)
            temporary.replace(destination)
            return
        except OSError as error:
            if (attempt == 2 or isinstance(error, UnsupportedImage)
                    or isinstance(error, HTTPError) and error.code in (403, 404)):
                raise
        finally:
            temporary.unlink(missing_ok=True)


def load_candidates(split, path):
    relevant = defaultdict(list)
    with path.open(newline="", encoding="utf-8-sig") as handle:
        for row in csv.DictReader(handle):
            image_id = row["ImageID"]
            mid = row["LabelName"]
            if mid in TARGETS or mid == FRUIT or mid in DISTRACTORS:
                relevant[image_id].append(row)

    for image_id, rows in relevant.items():
        if re.fullmatch(r"[a-f0-9]{16}", image_id) is None:
            raise ValueError(f"Invalid Open Images ID: {image_id}")
        targets = [row for row in rows if row["LabelName"] in TARGETS]
        fruit = [row for row in rows if row["LabelName"] == FRUIT]
        fruit_rows = targets + fruit
        if len(targets) > 15 or any(row["IsGroupOf"] == "1" for row in fruit_rows):
            continue
        if fruit_rows and all(row["IsDepiction"] == "1" for row in fruit_rows):
            yield Sample(split, image_id, negative="depiction")
        elif targets and not any(row["IsDepiction"] == "1" for row in targets):
            boxes = positive_boxes(targets)
            if boxes:
                yield Sample(split, image_id, boxes)
        elif not fruit_rows and any(row["LabelName"] in DISTRACTORS for row in rows):
            yield Sample(split, image_id, negative="distractor")


def positive_boxes(rows):
    boxes = []
    single_banana = sum(row["LabelName"] == "/m/09qck" for row in rows) == 1
    for row in rows:
        x1, x2, y1, y2 = (float(row[key]) for key in ("XMin", "XMax", "YMin", "YMax"))
        width, height = x2 - x1, y2 - y1
        area = width * height
        class_id = TARGETS[row["LabelName"]]
        if not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1 and 0.005 <= area <= 0.85):
            return ()
        if class_id == 1 and single_banana and area > 0.22 and 0.65 < width / height < 1.55:
            return ()
        boxes.append((class_id, (x1 + x2) / 2, (y1 + y2) / 2, width, height))
    return tuple(boxes)


def select_samples(candidates, completed, rejected):
    rng = random.Random(42)
    candidates = sorted((sample for sample in candidates if sample.image_id not in rejected),
                        key=lambda sample: (sample.split, sample.image_id))
    rng.shuffle(candidates)
    remaining = Counter(QUOTAS)
    selected = {sample.image_id: sample for sample in completed}
    for sample in completed:
        remaining.subtract(sample.classes)
    for class_id in (2, 0, 1, 3):
        for sample in candidates:
            if remaining[class_id] <= 0:
                break
            if class_id not in sample.classes or sample.image_id in selected:
                continue
            if all(remaining[other] > 0 for other in sample.classes):
                selected[sample.image_id] = sample
                remaining.subtract(sample.classes)
    remaining = Counter(NEGATIVE_QUOTAS)
    remaining.subtract(sample.negative for sample in completed if sample.negative)
    for sample in candidates:
        if sample.image_id not in selected and remaining[sample.negative] > 0:
            selected[sample.image_id] = sample
            remaining[sample.negative] -= 1
    return [sample for sample in selected.values() if sample not in completed]


def verify_jpeg(path):
    with Image.open(path) as image:
        if image.format != "JPEG":
            raise UnsupportedImage(f"expected JPEG, got {image.format}")
        image.load()


def md5(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "md5").hexdigest()


def sample_path(sample):
    return POOL / "images" / f"{sample.split}_{sample.image_id}.jpg"


def save_sample(sample, protected_hashes):
    image = sample_path(sample)
    label = POOL / "labels" / f"{image.stem}.txt"
    if not image.is_file():
        def validate(path):
            verify_jpeg(path)
            if md5(path) in protected_hashes:
                raise UnsupportedImage("MD5 duplicates own_val")

        download(JPEG_URL.format(split=sample.split, image_id=sample.image_id), image, validate)
    else:
        verify_jpeg(image)
        if md5(image) in protected_hashes:
            raise UnsupportedImage("MD5 duplicates own_val")
    content = "".join(f"{cls} {x:.8f} {y:.8f} {w:.8f} {h:.8f}\n" for cls, x, y, w, h in sample.boxes)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=label.parent, delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(content)
    try:
        temporary.replace(label)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be positive")

    for directory in (POOL, POOL / "_annotations", POOL / "images", POOL / "labels"):
        if directory.resolve() != directory:
            raise ValueError(f"The train pool must use real directories: {directory}")
        directory.mkdir(parents=True, exist_ok=True)

    candidates = []
    for split in SPLITS:
        path = POOL / "_annotations" / f"{split}-annotations-bbox.csv"
        if not path.is_file():
            print(f"Downloading {split} box annotations...", flush=True)
            download(BOXES_URL.format(split=split), path)
        candidates.extend(load_candidates(split, path))
    available = Counter(cls for sample in candidates for cls in sample.classes)
    protected = {md5(path) for path in (DATA / "own_val" / "images").rglob("*") if path.is_file()}
    if not protected:
        raise ValueError("own_val is required for Open Images MD5 verification")
    existing = {path for path in (POOL / "images").glob("*.jpg")}
    completed = {sample for sample in candidates if sample_path(sample) in existing
                 and (POOL / "labels" / sample_path(sample).with_suffix(".txt").name).is_file()}
    if any(md5(path) in protected for path in existing):
        raise ValueError("The existing Open Images pool contains an own_val duplicate")
    rejected = set()
    errors = 0
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        for _ in range(2):
            selected = select_samples(candidates, completed, rejected)
            if not selected:
                break
            print(f"Checking or downloading {len(selected)} selected JPEGs...", flush=True)
            jobs = [executor.submit(save_sample, sample, protected) for sample in selected]
            for sample, job in zip(selected, jobs, strict=True):
                try:
                    job.result()
                except OSError as error:
                    rejected.add(sample.image_id)
                    errors += not isinstance(error, UnsupportedImage)
                    print(f"Skipped {sample.split}/{sample.image_id}: {error}", flush=True)
                else:
                    completed.add(sample)

    images = Counter(cls for sample in completed for cls in sample.classes)
    boxes = Counter(box[0] for sample in completed for box in sample.boxes)
    negatives = Counter(sample.negative for sample in completed if sample.negative)
    for class_id, name in enumerate(CLASSES):
        print(f"{name}: {images[class_id]}/{QUOTAS[class_id]} photos, {boxes[class_id]} boxes "
              f"({available[class_id]} eligible photos)")
    for category, quota in NEGATIVE_QUOTAS.items():
        print(f"{category}: {negatives[category]}/{quota} photos")
    print(f"Total: {len(completed)} image/label pairs in {POOL}, {len(rejected)} skipped ({errors} errors)")
    return int(errors > 0 or not completed)


if __name__ == "__main__":
    raise SystemExit(main())
