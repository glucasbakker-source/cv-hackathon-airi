# Project Status (Agent Handoff)

- **Active Branch:** `feat/ui-polish` (branched from `main` at `dc1f96f`)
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
  4. **Frontend Product UI (`feat/frontend-ui`, merged at `dc1f96f`):**
     - React 18 + TypeScript + Vite + Tailwind CSS UI in `frontend/` (`frontend/dist/index.html` built cleanly, 0 `localhost` strings in `frontend/src/`).
     - Drag-and-drop upload + 4 verified showcase samples (`frontend/public/samples/{mix,bananas,low-light,empty}.jpg`), scalable SVG `bbox_xyxy` boxes, `conf` slider + 3 presets, low-light warnings, cafeteria display restock planner, USDA KBJU calculator with user-editable grams, PNG/JSON/CSV export, persistent SQLite history tab (save, reopen after restart, delete, selected/full CSV & JSON export), and `/api/model-info` card.
     - Verified live against `uvicorn` + `ruff check .` (clean) + `pytest -v` (**31 passed**).
  5. **Frontend UI Polish (`feat/ui-polish`, ready for commit & PR):**
     - Redesigned to a calm light-mode product UI (`#F7F7F5` canvas, `#FFFFFF` cards, `border-stone-200` hairlines, `text-stone-900` typography, `tabular-nums`, zero neon gradients/heavy shadows).
     - Single-screen desktop two-column layout (`62%` left canvas + compact upload/camera/demo/threshold controls, `38%` right 4-tab panel: «Счёт и витрина», «КБЖУ», «История», «О модели»).
     - Improved `DetectionViewport.tsx` & `export.ts` boxes (ruby-red `apple`, amber `banana`, emerald `pear`, mandarin `orange`), top-edge automatic inward label shift, and interactive per-class highlight filter from summary cards.
     - Added `CameraCaptureModal.tsx` (`navigator.mediaDevices.getUserMedia` -> JPEG capture -> `/api/predict` with track cleanup and unavailable-camera fallback).
     - Added clean Light / Dark theme switcher in `Header.tsx` (`darkMode: "class"` in `tailwind.config.js`, `localStorage` persistence `airi_cv_theme`, FOUC-free `<head>` init, graphite dark palette `#0F1115` / `#171A21` / `border-stone-800` across all tabs & modals).
     - Verified: `npm --prefix frontend run build` clean, 0 `localhost` in `frontend/src/`, `uv run --no-sync ruff check .` clean, `uv run --no-sync pytest -v` (**31 passed**).
- **Current Focus:**
  - Commit & merge `feat/ui-polish` -> `main`; drop `models/best.onnx` into `models/` for live end-to-end demo.
  - Upgrade to **Exp 2 (Model v2)**: add filtered **LVIS v1.0** (pears + individual bananas + clean oranges + citrus hard negatives) + **Hard-Negative Mining** from the 374 unused empty frames (`data/hard_neg_candidates/`) + optional Human-in-the-Loop prelabeling of remaining `train_pos`.
  - Evaluate & tune `conf*` on `own_val` (`mAP50`, `mAP50:95`, per-class P/R/F1, `Macro F1`, `Count MAE`) + Error Analysis (4–6 FP/FN cases).
- **Known Issues:**
  - `conf*`, `Macro F1`, `Count MAE`, and Error Analysis not yet computed on `own_val`; `configs/backend.yaml` metrics still placeholders until final model freeze.
  - Note: ONNX export embeds NMS `IoU=0.60`; align `configs/backend.yaml` during final integration.
- **Next Action:**
  1. Commit & merge `feat/ui-polish` -> `main`.
  2. Run Exp 2 (LVIS v1.0 + Hard-Negative Mining + optional `imgsz=800` / `yolo26m` comparison) on RTX 5060.
  3. Run full `own_val` evaluation (`ml/tune_threshold.py` updated for `Macro F1` + `Count MAE` + Error Analysis) and update `configs/backend.yaml` + `README.md`.
