# Project Status (Agent Handoff)

- **Active Branch:** `feat/exp3-champion` (cut from `main` / `origin/main` at `4e75041` after PRs #6 and #7)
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
  4. **Frontend UI Polish (`feat/ui-polish`, merged):**
     - Clean light/dark graphite product theme (`#F7F7F5` / `#0F1115`, FOUC-free `localStorage` switcher), single-screen 62/38 desktop layout, interactive class-click box highlight, native `<dialog>` webcam capture modal (`CameraCaptureModal.tsx`), 4 showcase demos, cafeteria display restock planner, USDA KBJU calculator, SQLite history + CSV/JSON export, and `/api/model-info` card.
     - Verified live E2E with real `models/best.onnx`, `npm --prefix frontend run build` clean, 0 `localhost` in `frontend/src/`, `ruff check .` clean, `pytest -v` (**31 passed**).
- **Exp 3** completed one 45-epoch `YOLO26m` stage at `800×800` (`batch=8`) on RTX 5060 Laptop (`2.14.1+cu130`). Training log `runs/exp3-training.log`, run `runs/train-pipeline/exp3-dxh0uwfm/`. Each epoch used 450 own and 841 open samples (299 empty), with zero MD5 overlap with `own_val` verified in `runs/exp3-md5-audit.json`.
- **Current deployment** uses Exp 3 in `models/best.onnx` with `conf=0.34`, embedded class-agnostic NMS at `iou=0.60` and the measured `own_val` metrics in `configs/backend.yaml`. PT/ONNX parity passed on three images. On 120 `own_val` images, Exp 3 scored mAP50 0.8417, mAP50:95 0.5582, Macro F1 0.8467 and Count MAE 0.5000, with 3 false boxes on 43 empty images and 204.04 ms CPU. See [EXPERIMENTS.md](EXPERIMENTS.md), `runs/evaluations/exp3.json` and `runs/error_analysis/exp3/`.
- **Organizer evaluation** is scheduled for Sun 6 Dec 08:00–10:00. Use the frozen `models/best.onnx` and `conf=0.34` with `ml/batch_infer.py` when the hidden test becomes available.
