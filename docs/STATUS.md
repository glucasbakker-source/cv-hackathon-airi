# Project Status (Agent Handoff)

- **Active Branch:** `feat/data-pipeline`
- **Last Working Milestone:** Own dataset normalization, deduplication, OIV7 prelabeling, and 2-split audit pipeline completed (`ml/prepare_and_prelabel.py`, `ml/audit_dataset.py`, `configs/data_pipeline.yaml`, `configs/splits.csv`, `tests/test_data_pipeline.py`).
  - Processed `data/raw_own` (1093 files: 1091 `.HEIC`, 1 `.JPG`, 1 skipped `.AAE` sidecar) into `data/own_work` (`1280px` max side, EXIF-transposed RGB `.jpg`, `data/own_work/data.yaml` with 4 classes).
  - Deduplication (MD5 + dHash Hamming distance `<= 4`) kept **1080** photos with **0% train/val overlap** (0 cross-split duplicates; removed 9 near-dups in `train`, 3 near-dups in `val`):
    - `train`: **960** (`train_pos`: 539/544, `train_empty`: 421/425)
    - `val`: **120** (`val_pos`: 77/80, `val_empty`: 43/43)
  - Prelabeling with `yolov8m-oiv7.pt` (`imgsz=640, conf=0.25, iou=0.55`) on 616 positive photos (`0.28 s/img` on CPU) produced:
    - `easy_single`: **53** (`train`: 53, `val`: 0) — 3 contact sheets (5×5) in `runs/prelabel_review/`
    - `hard_review`: **563** (`train`: 486, `val`: 77; includes 310 zero-box dim/hard frames and 107 banana frames) — 23 contact sheets (5×5) in `runs/prelabel_review/`
  - `ml/audit_dataset.py` verified 0% Data Leakage (MD5 & `scene_id`), 0 box-format errors, and saved `configs/splits.csv` (1080 rows).
- **Current Focus:** Manual review & correction of `runs/prelabel_review/hard_review` (prioritizing `val_pos` 77 photos + banana bunches) and quick scan of `easy_single` (3 sheets), then re-running `ml/audit_dataset.py --data-dir data/own_work --manifest-out configs/splits.csv`.
- **Known Issues:**
  - Before manual review, automatic `yolov8m-oiv7.pt` boxes on `val` are below the `docs/BRIEF.md` quota of `>=15/class` for `apple` (8), `pear` (1), and `orange` (11) (while `banana=53`, `train` passes all quotas: `apple=104, banana=172, pear=61, orange=70`). Expected to pass once `val_pos` (`hard_review`) frames are manually labeled.
  - Note: raw photos folder on disk is `data/raw_own` (not `data/row_own`); untouched (1093 files intact).
- **Next Action:**
  1. Visually review `runs/prelabel_review/easy_single_sheet_*.jpg` (3 sheets) and manually label/correct `hard_review` (`val_pos` first, especially individual bananas in bunches per `docs/LABELING_PROTOCOL.md`).
  2. Re-run `uv run python ml/audit_dataset.py --data-dir data/own_work --manifest-out configs/splits.csv` until exit code `0` (`[OK]`).
  3. Commit `feat/data-pipeline` and open PR into `main`; proceed to open training pool (LVIS + OIV7) and YOLO26 training.
