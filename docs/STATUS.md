# Project Status (Agent Handoff)

- **Active Branch:** `feat/exp2-lvis-eval` (from `main` at `dc1f96f`)
- **Last Working Milestones:**
  1. **Backend & QA (`feat/backend-sqlite`, merged — see [BACKEND_QA_REPORT.md](BACKEND_QA_REPORT.md)):**
     - RTX 5060 Laptop GPU verified locally (`PyTorch 2.14.1+cu130`, `torch.cuda.is_available() == True`).
     - FastAPI + SQLite (`app/main.py`, `app/db.py`, `data/history.db`, `data/uploads/`) ready in mock/ONNX mode; EXIF/RGB normalization, 4 classes, USDA nutrition reference, low-light warning (< 55), full/selected CSV/JSON history export, static `frontend/dist` mount.
     - `pytest -v` passed all 18 API tests + CPU ONNX smoke test.
  2. **Own Data Pipeline & Hand-Verified v1 Splits (`feat/data-pipeline`, merged):**
     - Normalized 1093 raw files (`data/raw_own`) into `data/own_work` (1080 deduplicated EXIF-baked RGB `.jpg`, 0% train/val leakage).
     - Hand-labeled & cross-checked core dataset (`data/own_train`: 225 = 178 pos + 47 empty, `apple=82, banana=118, pear=84, orange=43`; `data/own_val`: 120 = 77 pos + 43 empty, `apple=77, banana=179, pear=32, orange=35`; excluded flagged `3497`/`3864`; saved 374 empty frames to `data/hard_neg_candidates/`). Passed `ml/audit_dataset.py --require-background --check-quotas` with 0 errors.
  3. **Baseline v1 Training & ONNX Export (RTX 5060, `runs/train-pipeline/train-xrou_bqc/`):**
     - Stage 1: 40 epochs (`own_train` ×2 + 291 Open Images V7 = 741 samples); Stage 2: 25 epochs (`own_train` 225).
     - Selected stage 2 checkpoint on 120 `own_val`: **`mAP@0.50 = 0.829`**, **`mAP@0.50:0.95 = 0.603`**.
     - Verified `models/best.onnx` (PT/ONNX parity 3/3 frames, **47.1 ms/img** CPU latency at 640×640 on Core i5-14450HX after 2 warmups).
  4. **Frontend Product UI (`feat/frontend-ui`, merged):**
     - React 18 + TypeScript + Vite + Tailwind CSS UI in `frontend/` (`frontend/dist/index.html` built cleanly, 0 `localhost` strings in `frontend/src/`).
     - Drag-and-drop upload + 4 verified showcase samples (`frontend/public/samples/{mix,bananas,low-light,empty}.jpg`), scalable SVG `bbox_xyxy` boxes, `conf` slider + 3 presets, low-light warnings, cafeteria display restock planner, USDA KBJU calculator with user-editable grams, PNG/JSON/CSV export, persistent SQLite history tab (save, reopen after restart, delete, selected/full CSV & JSON export), and `/api/model-info` card.
     - Verified live against `uvicorn` + `ruff check .` (clean) + `pytest -v` (**31 passed**).
  5. **Exp 1 exported-model evaluation (`feat/exp2-lvis-eval`):**
     - `models/exp1_best.onnx` is a byte-for-byte copy of the original `models/best.onnx`. The 120-frame report in `runs/evaluations/exp1.json` records `conf*=0.40`, mAP 0.802032 / 0.556572, Macro F1 0.756658, per-class Count MAE 0.250000, and total Count MAE 0.866667. See [EXPERIMENTS.md](EXPERIMENTS.md) for class metrics and `runs/error_analysis/exp1/` for six visualizations.
  6. **Exp 2 completed on RTX 5060 Laptop:** `configs/lvis_exp2_images.txt` pins 470 images and `data/lvis_pool/manifest.json` records their MD5s and sources. Run `runs/train-pipeline/train-gp48gl9r/` completed 50 + 30 epochs with 1,436 Stage 1 and 1,278 Stage 2 samples including repeats, all 19 reviewed LVIS pear frames in Stage 2, and zero MD5 overlap with `own_val`.
     - Stage 2 exported to `models/exp2_best.onnx`. PT/ONNX parity passed on three frames with three matched detections. The ONNX evaluation at `conf*=0.35` scored mAP 0.840403 / 0.611600, Macro F1 0.817058, per-class Count MAE 0.204167, total Count MAE 0.666667 and 49.51 ms/image on Core i5-14450HX. See `runs/evaluations/exp2.json` and `runs/error_analysis/exp2/`.
- **Selected model:** `models/best.onnx` is byte-for-byte identical to `models/exp2_best.onnx`. Exp 1 remains available in `models/exp1_best.onnx`. Both models were compared on the same 120 `own_val` images. See [EXPERIMENTS.md](EXPERIMENTS.md).
- **Known Issues:** The ONNX graph embeds NMS IoU 0.60. Final integration can use `conf*=0.35` and the Exp 2 metrics above in the backend configuration. The organizer test has not been evaluated.
