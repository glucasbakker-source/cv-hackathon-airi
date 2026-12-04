# Project Status (Agent Handoff)

- **Active Branch:** `feat/data-pipeline` (synced with `origin/main` after `feat/backend-sqlite` PR #2)
- **Last Working Milestones:**
  1. **Backend & QA (`feat/backend-sqlite`, merged to `main` — see [BACKEND_QA_REPORT.md](BACKEND_QA_REPORT.md)):**
     - NVIDIA GeForce RTX 5060 Laptop GPU verified locally (`PyTorch 2.14.1+cu130`, `torch.cuda.is_available() == True`).
     - FastAPI + SQLite (`app/main.py`, `app/db.py`, `data/history.db`, `data/uploads/`) ready in mock/ONNX mode (`uv run uvicorn app.main:app --port 8000`); EXIF/RGB normalization, 4 classes, USDA nutrition reference, low-light warning (< 55), full/selected CSV/JSON history export, static `frontend/dist` mount.
     - `ruff check .` passed; `pytest -v` passed all 18 API tests + CPU ONNX smoke test.
  2. **Own Data Pipeline (`feat/data-pipeline`):**
     - Normalized 1093 raw files in `data/raw_own` (1091 `.HEIC`, 1 `.JPG`, 1 skipped `.AAE`) into `data/own_work` (`1280px` max side, EXIF-transposed RGB `.jpg`, `data/own_work/data.yaml` with 4 classes).
     - Deduplication (MD5 + dHash `<= 4`) kept **1080** photos with **0% train/val leakage**:
       - `train`: **960** (`train_pos`: 539, `train_empty`: 421)
       - `val`: **120** (`val_pos`: 77, `val_empty`: 43)
     - OIV7 prelabeling (`yolov8m-oiv7.pt`) split 616 positives into `easy_single` (53, 3 sheets) and `hard_review` (563, 23 sheets) in `runs/prelabel_review/`.
     - `ml/audit_dataset.py` verified 0% leakage and exported `configs/splits.csv` (1080 rows); `test_data_pipeline.py` passed 13 tests.
- **Current Focus:**
  - Teammate (`feat/train-pipeline`): Open Images V7 open training pool (`data/open_pool`), `ml/train_yolo26.py`, RTX 5060 smoke test, `ml/batch_infer.py`.
  - User: Hand-label core set (`77 val_pos` + `~180 train_pos`) in MakeSense.ai -> train Baseline v1 -> Active Learning prelabel remaining `train_pos`.
- **Known Issues:**
  - Auto-prelabel boxes on `val` are below `>=15/class` for `apple` (8), `pear` (1), `orange` (11) (`banana=53`); will be closed after manual labeling of the 77 `val_pos` images.
  - Trained `models/best.onnx` pending; `configs/backend.yaml` metrics are placeholders until `own_val` evaluation.
- **Next Action:**
  1. Push & merge `feat/data-pipeline` -> `main` (0 conflicts).
  2. Hand-label `77 val_pos` + `~180 train_pos` -> re-run `ml/audit_dataset.py` -> hand off dataset to RTX 5060 for Baseline v1 training.
  3. Build React + Tailwind UI (`feat/frontend-ui`) against live FastAPI backend.
