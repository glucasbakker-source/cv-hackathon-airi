# Project Status (Agent Handoff)

- **Active Branch:** `feat/ui-polish` (synced with `origin/main` at `51e7729` after PR #6 `feat/exp2-lvis-eval`)
- **Last Working Milestones:**
  1. **Backend & QA (`feat/backend-sqlite`, merged — see [BACKEND_QA_REPORT.md](BACKEND_QA_REPORT.md)):**
     - RTX 5060 Laptop GPU verified locally (`PyTorch 2.14.1+cu130`, `torch.cuda.is_available() == True`).
     - FastAPI + SQLite (`app/main.py`, `app/db.py`, `data/history.db`, `data/uploads/`) ready in mock/ONNX mode; EXIF/RGB normalization, 4 classes, USDA nutrition reference, low-light warning (< 55), full/selected CSV/JSON history export, static `frontend/dist` mount.
     - `pytest -v` passed all 18 API tests + CPU ONNX smoke test.
  2. **Own Data Pipeline & Hand-Verified v1 Splits (`feat/data-pipeline`, merged):**
     - Normalized 1093 raw files (`data/raw_own`) into `data/own_work` (1080 deduplicated EXIF-baked RGB `.jpg`, 0% train/val leakage).
     - Hand-labeled & cross-checked core dataset (`data/own_train`: 225 = 178 pos + 47 empty, `apple=82, banana=118, pear=84, orange=43`; `data/own_val`: 120 = 77 pos + 43 empty, `apple=77, banana=179, pear=32, orange=35`; excluded flagged `3497`/`3864`; saved 374 empty frames to `data/hard_neg_candidates/`). Passed `ml/audit_dataset.py --require-background --check-quotas` with 0 errors.
  3. **Exp 1 & Exp 2 (`feat/exp2-lvis-eval`, merged):**
     - `Exp 1` (`models/exp1_best.onnx`, 291 OIV7 + 225 `own_train`): 120-frame `own_val` ONNX eval at `conf*=0.40` scored `mAP@0.50 = 0.8020`, `mAP@0.50:0.95 = 0.5566`, `Macro F1 = 0.7567`, `per_class_mae = 0.2500`, `total_count_mae = 0.8667`, `47.27 ms` CPU.
     - `Exp 2` (`models/exp2_best.onnx`, +470 visually cleaned LVIS frames pinned in `configs/lvis_exp2_images.txt`): 120-frame `own_val` ONNX eval at `conf*=0.35` scored **`mAP@0.50 = 0.8404`**, **`mAP@0.50:0.95 = 0.6116`**, **`Macro F1 = 0.8171`**, **`per_class_mae = 0.2042`**, **`total_count_mae = 0.6667`**, `49.51 ms` CPU. See [EXPERIMENTS.md](EXPERIMENTS.md), `runs/evaluations/`, and `runs/error_analysis/`.
  4. **Frontend UI Polish (`feat/ui-polish`, ready to merge):**
     - Clean light/dark graphite product theme (`#F7F7F5` / `#0F1115`, FOUC-free `localStorage` switcher), single-screen 62/38 desktop layout, interactive class-click box highlight, native `<dialog>` webcam capture modal (`CameraCaptureModal.tsx`), 4 showcase demos, cafeteria display restock planner, USDA KBJU calculator, SQLite history + CSV/JSON export, and `/api/model-info` card.
     - Verified live E2E with real `models/best.onnx`, `npm --prefix frontend run build` clean, 0 `localhost` in `frontend/src/`, `ruff check .` clean, `pytest -v` (**31 passed**).
- **Current Focus:**
  - Merge `feat/ui-polish` -> `main` (0 conflicts).
  - Run champion **Exp 3** (`feat/exp3-champion` on RTX 5060): `YOLO26m @ imgsz=800`, `freeze=10`, `warmup_bias_lr=0.0`, `cos_lr=True`, `agnostic_nms=True`, balanced 60:40 open/own single stage, fixed Open Images pear filter + LVIS lookalike hard negatives, dynamic ONNX `imgsz` in `app/main.py`, and final `configs/backend.yaml` metrics sync.
- **Known Issues:**
  - `configs/backend.yaml` metrics & `default_conf` will be updated with final champion model values in `feat/exp3-champion`; organizer hidden test runs Sun 6 Dec 08:00–10:00.
