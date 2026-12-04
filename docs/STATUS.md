# Project Status (Agent Handoff)

- **Active Branch:** `feat/train-pipeline` (synced with `origin/main` after PR #2 `feat/backend-sqlite` and PR #3 `feat/data-pipeline`)
- **Last Working Milestones:**
  1. **Backend & QA (`feat/backend-sqlite`, merged — see [BACKEND_QA_REPORT.md](BACKEND_QA_REPORT.md)):**
     - RTX 5060 Laptop GPU verified locally (`PyTorch 2.14.1+cu130`, `torch.cuda.is_available() == True`).
     - FastAPI + SQLite (`app/main.py`, `app/db.py`, `data/history.db`, `data/uploads/`) ready in mock/ONNX mode (`uv run uvicorn app.main:app --port 8000`); EXIF/RGB normalization, 4 classes, USDA nutrition reference, low-light warning (< 55), full/selected CSV/JSON history export, static `frontend/dist` mount.
     - `ruff check .` passed; `pytest -v` passed all 18 API tests + CPU ONNX smoke test.
  2. **Own Data Pipeline (`feat/data-pipeline`, merged):**
     - Normalized 1093 raw files in `data/raw_own` (1091 `.HEIC`, 1 `.JPG`, 1 skipped `.AAE`) into `data/own_work` (`1280px` max side, EXIF-transposed RGB `.jpg`, `data/own_work/data.yaml` with 4 classes).
     - Deduplication (MD5 + dHash `<= 4`) kept **1080** photos with **0% train/val leakage** (`train`: 539 pos + 421 empty = 960; `val`: 77 pos + 43 empty = 120).
     - `ml/audit_dataset.py` verified 0% leakage and exported `configs/splits.csv`; `test_data_pipeline.py` passed 13 tests.
  3. **Training, Open Pool & Batch Inference (`feat/train-pipeline` — see [ML_PIPELINE_REPORT.md](ML_PIPELINE_REPORT.md)):**
     - `ml/download_open_pool.py` fetched **291** verified Open Images V7 pairs into `data/open_pool` (193 pos: 89 apple, 17 banana, 34 pear, 60 orange; 98 empty hard negatives: 18 depictions + 80 distractors).
     - `ml/train_yolo26.py` + `configs/train.yaml` implemented 2-stage YOLO26 training (`AdamW`, `hsv_h=0.012`, `hsv_v=0.60`, Albumentations 2 `CoarseDropout`/shadows/blur without `ToGray`, `nms=True`, `IoU=0.60`, ONNX `simplify=True` export + PT/ONNX parity + CPU latency check).
     - `--smoke-test` passed on RTX 5060 Laptop (`cu130`, PT/ONNX parity verified, 5.8 ms CPU latency at 160×160 on Core i5-14450HX).
     - `ml/batch_infer.py` verified on ONNX (YOLO TXT with conf, COCO-like `predictions.json`, `summary.csv`, `visualizations/`).
- **Current Focus:**
  - Manual `Rect` labeling of core batches in MakeSense.ai (`1_val_77`, `2_train_you_90`, `3_train_friend_90` — uniformly sampled across all fruit types), then Baseline v1 training on RTX 5060 + Human-in-the-Loop prelabeling of remaining 359 `train_pos`.
- **Product Concept for Pitch:**
  - University cafeteria fruit display control: staff photographs display before a break, verifies per-class counts against shift targets, sees how many pieces to restock, tracks approximate USDA calories, and saves dated SQLite audit records for shift leads.
- **Known Issues:**
  - Trained `models/best.onnx`, real `own_val` metrics (`mAP50`, `mAP50:95`, `Macro F1`, `Count MAE`, CPU 640×640 ms), frozen `conf*`, and `frontend/` UI are pending.
  - Note: ONNX export embeds NMS `IoU=0.60`; align `configs/backend.yaml` during model integration (distinct from evaluation matching `IoU=0.50`).
- **Next Action:**
  1. Merge `feat/train-pipeline` -> `main` (0 conflicts).
  2. Finish manual labeling of core 257 photos -> assemble `data/own_train` & `data/own_val` -> run `ml/audit_dataset.py` -> train Baseline v1 on RTX 5060.
  3. Build React + Tailwind UI (`feat/frontend-ui`) against live FastAPI backend before Checkpoint #1 (12:00).
