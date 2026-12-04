# Case Brief — AtomAI Hack (AIRI × ИИКС НИЯУ МИФИ, 4–6 Dec 2026)

## 1. Product Goal & User
- **Task:** Local Computer Vision app that detects whole fruits on photos, displays bounding boxes, class labels, confidences and per-class counts, saves selected scenes to a persistent database, reopens history after restart, and exports selected records or full history to CSV/JSON.
- **Bonus Feature (Product Value):** Approximate calorie & macro (KBJU) cards citing **USDA FoodData Central** (base values per 100 g; user inputs/edits portion mass in grams) + low-light image warning.
- **Deployment:** Single-port local offline app (`http://localhost:8000`): FastAPI serving `/api/*` + SQLite (`data/history.db`) + built React/Tailwind static UI (`frontend/dist`).

## 2. CV Task & 4 Mandatory Classes
- **Task Type:** Object Detection (`task="detect"`, YOLO26s/m exported to `models/best.onnx`, `nms=True` one-to-many head, `ImageOps.exif_transpose(img).convert("RGB")`).
- **Classes (ONLY these 4 classes are evaluated — do NOT add extra classes that hurt core accuracy):**
  - `0: apple` (Spec ID 1) — whole apple of any color/variety
  - `1: banana` (Spec ID 2) — individual whole banana; **every distinguishable banana in a bunch gets its own box**
  - `2: pear` (Spec ID 3) — whole pear of any color/variety
  - `3: orange` (Spec ID 4) — whole orange with peel; **mandarins, tangerines, and lemons are NOT `orange` (background)**
- **Labeling Rules:** Box around visible part only; truncated fruits clipped to image edge; fruits on screens or packaging are background (NOT targets).

## 3. Data Requirements & Anti-Leakage Rules
- **Own Hackathon Dataset (MANDATORY minimum):**
  - Total: **>= 200 photos** (`>= 160` with target fruits, `>= 40` empty/hard-negative frames); `>= 60` boxes per class.
  - `own_train`: **>= 150 own photos** (`>= 30` empty, `>= 40` boxes per class).
  - `own_val`: **>= 50 own photos** (`>= 10` empty, `>= 15` boxes per class). **100% own photos, strictly isolated from training.**
  - Group-aware split strictly by `scene_id` / shooting series (`0% Data Leakage`). Manifest saved in `configs/splits.csv`.
- **Open Training Pool (train ONLY, never val; sources & licenses credited in README):**
  - Filtered **LVIS v1.0** (individual bananas, clean oranges separated from clementine/mandarin, pears) + **Open Images V7** (`val`/`test` CSVs for pears + `IsDepiction=1` / citrus / kitchen hard negatives).
  - 2-stage training with `own_train` oversampling, `optimizer="AdamW"`, `hsv_h <= 0.015`, strong `hsv_v=0.60`, and `A.CoarseDropout` for occlusions/poor lighting.
- **Organizer Hidden Test (Sun 6 Dec, 08:00–10:00):**
  - 100 unseen photos (20 empty, >= 50 boxes/class; poor lighting, occlusions, hard angles).
  - Weights, preprocessing, and `conf*` are **frozen before 21:00 Dec 5**. No retraining, threshold tuning, or manual edits on organizer test!
  - Run via pre-built CLI `ml/batch_infer.py`.

## 4. Required Metrics & Deliverables
- **Metrics (reported separately for `own_val` and organizer test at `IoU=0.50`, fixed `conf*`):**
  - `mAP@0.50`, `mAP@0.50:0.95`, per-class `Precision`, `Recall`, `F1`, **`Macro F1`** (mean of 4 class F1s), **`Count MAE`** (mean absolute counting error), and CPU inference speed with PC hardware specs.
- **Hard Deadlines:**
  - **Sat 5 Dec:** Checkpoints **12:00–13:00** & **18:30–19:30**; **21:00 HARD CODE FREEZE** & GitHub repo link submission (tag/commit hash + 9 mandatory `README.md` sections + accessible weights link).
  - **Sun 6 Dec:** **08:00–10:00** organizer hidden test run + 1 organizer-approved README-only commit with test metrics; **10:00** presentation upload; **10:30+** online defense (5 min pitch + 3 min Q&A).
