"""Download a filtered, train-only LVIS v1 pool with COCO instance cross-checks."""

import argparse
import io
import json
import math
import random
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from download_open_pool import download, md5, verify_jpeg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
POOL = ROOT / "data" / "lvis_pool"
EXP3_POOL = ROOT / "data" / "lvis_exp3_pool"
OWN_VAL = ROOT / "data" / "own_val"
EXP2_IMAGE_IDS = ROOT / "configs" / "lvis_exp2_images.txt"
SEED = 42
LVIS_TARGETS = {12: (0, "apple"), 45: (1, "banana"), 776: (2, "pear"), 735: (3, "orange_(fruit)")}
DISTRACTORS = {266: "clementine", 666: "mandarin_orange", 639: "lemon", 647: "lime", 1099: "tomato"}
# LVIS v1 has annotated categories for avocado and peach. Mango is not in its vocabulary.
LOOKALIKES = {27: "avocado", 774: "peach"}
COCO_TARGETS = {53: (0, "apple"), 52: (1, "banana"), 55: (3, "orange")}
CLASS_NAMES = ("apple", "banana", "pear", "orange", "hard_negative")
QUOTAS = dict(enumerate((120, 220, 250, 160, 80)))
COCO_BUCKET = "https://s3.amazonaws.com/images.cocodataset.org"
COCO_ARCHIVE = "annotations_trainval2017.zip"
LVIS_ARCHIVES = tuple(f"lvis_v1_{split}.json.zip" for split in ("train", "val"))


@dataclass(frozen=True)
class Sample:
    image_id: int
    split: str
    url: str
    size: tuple[int, int]
    boxes: tuple
    groups: frozenset[int]
    license_id: int
    flickr_url: str

    @property
    def stem(self):
        return f"lvis_{self.image_id:012d}"


class JsonStream:
    """Read individual records from a large top-level JSON array in a ZIP."""

    def __init__(self, handle):
        self.handle = handle
        self.buffer = ""
        self.pos = 0
        self.decoder = json.JSONDecoder()

    def refill(self):
        chunk = self.handle.read(256 * 1024)
        self.buffer = self.buffer[self.pos:] + chunk
        self.pos = 0
        return bool(chunk)

    def peek(self):
        while True:
            while self.pos < len(self.buffer):
                char = self.buffer[self.pos]
                if char not in " \r\t\n":
                    return char
                self.pos += 1
            if not self.refill():
                return ""

    def consume(self, char):
        if self.peek() != char:
            raise ValueError(f"Expected {char!r} in annotation JSON")
        self.pos += 1

    def value(self):
        self.peek()
        while True:
            try:
                value, self.pos = self.decoder.raw_decode(self.buffer, self.pos)
                return value
            except json.JSONDecodeError:
                if not self.refill():
                    raise

    def records(self):
        self.consume("{")
        while self.peek() != "}":
            key = self.value()
            self.consume(":")
            if self.peek() == "[":
                self.consume("[")
                while self.peek() != "]":
                    yield key, self.value()
                    if self.peek() == "]":
                        break
                    self.consume(",")
                self.consume("]")
            else:
                self.value()
            if self.peek() == "}":
                break
            self.consume(",")
        self.consume("}")
        if self.peek():
            raise ValueError("Unexpected data after annotation JSON")


def records(archive, member):
    with zipfile.ZipFile(archive) as zipped, zipped.open(member) as raw, io.TextIOWrapper(raw, encoding="utf-8") as text:
        yield from JsonStream(text).records()


def check_categories(actual, expected, source):
    for category_id, name in expected.items():
        if actual.get(category_id) != name:
            raise ValueError(f"Unexpected category {category_id} in {source}: expected {name}")


def lvis_rows(archive, lookalikes_only=False):
    images, categories = {}, {}
    positive, distractors = defaultdict(list), defaultdict(set)
    relevant_distractors = DISTRACTORS | LOOKALIKES if lookalikes_only else DISTRACTORS
    for kind, row in records(archive, archive.name.removesuffix(".zip")):
        if kind == "images":
            images[row["id"]] = row
        elif kind == "categories":
            categories[row["id"]] = row["name"]
        elif kind == "annotations":
            category = row["category_id"]
            if category in LVIS_TARGETS:
                positive[row["image_id"]].append(row)
            elif category in relevant_distractors and not row.get("iscrowd", 0):
                distractors[row["image_id"]].add(category)
    check_categories(categories, {idx: name for idx, (_, name) in LVIS_TARGETS.items()}
                     | relevant_distractors, archive.name)
    return images, positive, distractors


def coco_rows(archive, image_ids):
    for split in ("val", "train"):
        member = f"annotations/instances_{split}2017.json"
        categories, covered, crowd, fruits = {}, set(), set(), defaultdict(set)
        for kind, row in records(archive, member):
            if kind == "categories":
                categories[row["id"]] = row["name"]
            elif kind == "images" and row["id"] in image_ids:
                covered.add(row["id"])
            elif kind == "annotations" and row["image_id"] in image_ids:
                if row["iscrowd"] == 1:
                    crowd.add(row["image_id"])
                category = row["category_id"]
                if category in COCO_TARGETS:
                    fruits[row["image_id"]].add(COCO_TARGETS[category][0])
        check_categories(categories, {idx: name for idx, (_, name) in COCO_TARGETS.items()}, member)
        yield covered, crowd, fruits


def yolo_boxes(rows, width, height, supplement=False):
    boxes = []
    for row in rows:
        cls = LVIS_TARGETS[row["category_id"]][0]
        x, y, w, h = row["bbox"]
        if not all(math.isfinite(value) for value in (x, y, w, h)) or row.get("iscrowd", 0):
            return ()
        left, top = max(0.0, x), max(0.0, y)
        right, bottom = min(width, x + w), min(height, y + h)
        if right <= left or bottom <= top:
            return ()
        bw, bh = (right - left) / width, (bottom - top) / height
        if not 0.005 <= bw * bh <= 0.85:
            return ()
        if cls == 1:
            # A compact, densely filled or disconnected mask is ambiguous for whole-piece banana labels.
            fill = row["area"] / (w * h)
            if len(row["segmentation"]) != 1 or (0.65 < w / h < 1.55 and fill > 0.58):
                return ()
            if supplement and bw * bh > 0.20 and 0.65 < w / h < 1.55:
                return ()
        boxes.append((cls, (left + right) / (2 * width), (top + bottom) / (2 * height), bw, bh))
    return tuple(boxes)


def candidates(lvis_archives, coco_archive, supplement=False):
    lvis = [lvis_rows(archive, supplement) for archive in lvis_archives]
    relevant = set().union(*(positive.keys() | distractors.keys() for _, positive, distractors in lvis))
    covered, crowd, coco = set(), set(), defaultdict(set)
    for covered_part, crowd_part, coco_part in coco_rows(coco_archive, relevant):
        covered.update(covered_part)
        crowd.update(crowd_part)
        for image_id, groups in coco_part.items():
            coco[image_id].update(groups)

    result = {}
    for archive, (images, positive, distractors) in zip(lvis_archives, lvis, strict=True):
        for image_id in sorted(positive.keys() | distractors.keys()):
            image = images[image_id]
            if (image_id not in covered or image_id in crowd
                    or not LVIS_TARGETS.keys().isdisjoint(image["not_exhaustive_category_ids"])):
                continue
            rows = positive.get(image_id, ())
            classes = {LVIS_TARGETS[row["category_id"]][0] for row in rows}
            if supplement and 2 not in classes and (classes or LOOKALIKES.keys().isdisjoint(distractors[image_id])):
                continue
            if not coco[image_id] <= classes or len(rows) > 12:
                continue
            if 3 in classes and not {266, 666}.isdisjoint(distractors.get(image_id, ())):
                continue
            size = (image["width"], image["height"])
            boxes = yolo_boxes(rows, *size, supplement=supplement)
            if rows and not boxes:
                continue
            source = urlsplit(image["coco_url"])
            if source.netloc != "images.cocodataset.org" or source.path.split("/")[-1] != f"{image_id:012d}.jpg":
                raise ValueError(f"Unexpected LVIS coco_url: {image['coco_url']}")
            split = archive.name.split("_")[2].split(".")[0]
            result[image_id] = Sample(image_id, split, COCO_BUCKET + source.path, size, boxes,
                                      frozenset(classes or {4}), image["license"], image["flickr_url"])
    return result


def select(samples, remaining, done, rejected, quotas):
    available = [sample for sample in samples if sample.image_id not in done and sample.image_id not in rejected]
    selected = {}
    for group in (2, 1, 3, 0, 4):
        for sample in available:
            if remaining[group] <= 0:
                break
            if (group in sample.groups and sample.image_id not in selected
                    and all(remaining[cls] > 0 for cls in sample.groups & quotas.keys())):
                selected[sample.image_id] = sample
                remaining.subtract(sample.groups)
    return list(selected.values())


def read_ids(path):
    return {int(row) for row in path.read_text(encoding="utf-8").splitlines()
            if row.strip() and not row.lstrip().startswith("#")}


def validate_image(path, sample):
    verify_jpeg(path)
    with Image.open(path) as image:
        if image.size != sample.size or image.getexif().get(274, 1) != 1:
            raise OSError("JPEG dimensions or orientation disagree with LVIS boxes")
    return md5(path)


def fetch(sample, folder):
    path = folder / f"{sample.stem}.jpg"
    download(sample.url, path)
    return path, validate_image(path, sample)


def write_label(path, sample):
    label = "".join(f"{cls} {x:.8f} {y:.8f} {w:.8f} {h:.8f}\n" for cls, x, y, w, h in sample.boxes)
    path.write_text(label, encoding="utf-8")


def populate(samples, pool, own_val, workers, exclusions, refill, quotas, other_pools=()):
    image_dir, label_dir = pool / "images", pool / "labels"
    validation = [path for path in (own_val / "images").rglob("*") if path.is_file()]
    if len(validation) != 120:
        raise ValueError(f"Expected 120 own_val files for MD5 verification, found {len(validation)}")
    seen = {md5(path) for path in validation}
    for other in other_pools:
        seen.update(md5(path) for path in (other / "images").rglob("*") if path.is_file())
    for directory in (image_dir, label_dir):
        if directory.resolve() != directory:
            raise ValueError(f"Expected a regular output directory: {directory}")
        directory.mkdir(parents=True, exist_ok=True)

    for folder, suffix in ((image_dir, ".jpg"), (label_dir, ".txt")):
        quarantine = pool / "_excluded" / folder.name
        for image_id in exclusions:
            path = folder / f"lvis_{image_id:012d}{suffix}"
            if path.is_file():
                if quarantine.resolve() != quarantine or path.is_symlink():
                    raise ValueError(f"Unexpected symlink during LVIS quarantine: {path}")
                quarantine.mkdir(parents=True, exist_ok=True)
                path.replace(quarantine / path.name)

    by_stem = {sample.stem: sample for sample in samples.values()}
    done, rejected, counts = {}, set(), Counter()
    for path in sorted(image_dir.iterdir()):
        sample = by_stem.get(path.stem)
        if sample is None or path.suffix != ".jpg" or path.is_symlink():
            raise ValueError(f"Unexpected image in existing LVIS pool: {path}")
        digest = validate_image(path, sample)
        if digest in seen or any(counts[group] >= quotas[group] for group in sample.groups & quotas.keys()):
            raise ValueError(f"Existing LVIS image duplicates content or exceeds a quota: {path}")
        write_label(label_dir / f"{sample.stem}.txt", sample)
        counts.update(sample.groups)
        seen.add(digest)
        done[sample.image_id] = (sample, digest)

    shuffled = sorted(samples.values(), key=lambda sample: sample.image_id)
    random.Random(SEED).shuffle(shuffled)
    with TemporaryDirectory(dir=pool) as tmp, ThreadPoolExecutor(max_workers=workers) as executor:
        for _ in range(3 if refill else 0):
            batch = select(shuffled, Counter(quotas) - counts, done, rejected, quotas)
            if not batch:
                break
            print(f"Downloading {len(batch)} selected JPEGs", flush=True)
            jobs = [executor.submit(fetch, sample, Path(tmp)) for sample in batch]
            for number, (sample, job) in enumerate(zip(batch, jobs, strict=True), 1):
                try:
                    path, digest = job.result()
                    if digest in seen:
                        raise OSError("MD5 duplicates own_val or the selected pool")
                except OSError as error:
                    rejected.add(sample.image_id)
                    print(f"Skipped {sample.stem}: {error}", flush=True)
                    continue
                pending_label = Path(tmp) / f"{sample.stem}.txt"
                write_label(pending_label, sample)
                path.replace(image_dir / path.name)
                pending_label.replace(label_dir / pending_label.name)
                counts.update(sample.groups)
                seen.add(digest)
                done[sample.image_id] = (sample, digest)
                if number % 100 == 0:
                    print(f"Checked {number}/{len(batch)} JPEGs", flush=True)
    if {path.name for path in label_dir.iterdir()} != {f"{sample.stem}.txt" for sample, _ in done.values()}:
        raise ValueError("Unexpected labels in LVIS pool")
    return counts, done


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=16)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--image-list", type=Path, help="Approved COCO image IDs (defaults to the reviewed Exp 2 pool)")
    selection.add_argument("--resample", action="store_true", help="Find new candidates by quota for visual review")
    selection.add_argument("--exp3-supplement", action="store_true", help="Add train-only pears and 25 LVIS lookalikes in a separate pool")
    parser.add_argument("--exclude-ids", type=Path, help="One manually rejected COCO image ID per line")
    parser.add_argument("--no-refill", action="store_true", help="Recheck the current pool and apply exclusions without replacement downloads")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be positive")

    cache = POOL / "_annotations"
    if cache.resolve() != cache:
        raise ValueError(f"Expected a regular LVIS annotation directory: {cache}")
    cache.mkdir(parents=True, exist_ok=True)
    urls = {name: f"https://dl.fbaipublicfiles.com/LVIS/{name}" for name in LVIS_ARCHIVES}
    urls[COCO_ARCHIVE] = f"{COCO_BUCKET}/annotations/{COCO_ARCHIVE}"
    with ThreadPoolExecutor(max_workers=len(urls)) as executor:
        for job in [executor.submit(download, url, cache / name)
                    for name, url in urls.items() if not (cache / name).is_file()]:
            job.result()

    print("Cross-checking LVIS with COCO instance annotations", flush=True)
    archive_names = LVIS_ARCHIVES[:1] if args.exp3_supplement else LVIS_ARCHIVES
    samples = candidates([cache / name for name in archive_names], cache / COCO_ARCHIVE, args.exp3_supplement)
    exclusions = read_ids(args.exclude_ids) if args.exclude_ids else set()
    quotas, pool, other_pools = QUOTAS, POOL, ()
    if args.exp3_supplement:
        quotas, pool = {2: QUOTAS[2], 4: 25}, EXP3_POOL
        other_pools = (POOL, ROOT / "data" / "open_pool", ROOT / "data" / "own_train")
        exclusions |= read_ids(EXP2_IMAGE_IDS)
        exclusions.update(int(path.stem.removeprefix("lvis_"))
                          for path in (POOL / "_excluded" / "images").glob("lvis_*.jpg"))
    samples = {image_id: sample for image_id, sample in samples.items() if image_id not in exclusions}
    available = Counter(group for sample in samples.values() for group in sample.groups)
    print({name: available[i] for i, name in enumerate(CLASS_NAMES)}, flush=True)
    approved = None
    if not (args.resample or args.exp3_supplement):
        approved = read_ids(args.image_list or EXP2_IMAGE_IDS)
        if not approved or approved - samples.keys():
            raise ValueError(f"Invalid approved LVIS image list, missing IDs: {sorted(approved - samples.keys())}")
        samples = {image_id: samples[image_id] for image_id in approved}
    counts, done = populate(samples, pool, OWN_VAL, args.workers, exclusions, not args.no_refill, quotas, other_pools)
    if approved is not None and approved - done.keys():
        raise RuntimeError(f"Approved LVIS images could not be materialized: {sorted(approved - done.keys())}")
    manifest = {
        "images": len(done),
        "classes": {name: {"eligible": available[i], "selected": counts[i], "quota": quotas.get(i)}
                    for i, name in enumerate(CLASS_NAMES)},
        "samples": [{"stem": sample.stem, "md5": digest, "lvis_split": sample.split, "url": sample.url,
                     "license_id": sample.license_id, "flickr_url": sample.flickr_url,
                     "classes": [CLASS_NAMES[i] for i in sorted(sample.groups)]}
                    for sample, digest in sorted(done.values(), key=lambda pair: pair[0].image_id)],
    }
    (pool / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["classes"], indent=2), flush=True)
    if Counter(quotas) - counts:
        print("Some quotas were unfilled after filtering and download verification", flush=True)


if __name__ == "__main__":
    main()
