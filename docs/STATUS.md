# Project Status (Agent Handoff)

- **Active Branch:** `feat/readme-and-assets` (working tree ready for user review before commit/PR to `main`)
- **Final Champion Deployed (`models/best.onnx`):**
  - **Model:** `models/exp7_cand_c_best.onnx` copied to `models/best.onnx` (Model Soup 70% Exp 6 + 30% Exp 7, `YOLO26m`, `imgsz=960`, `iou=0.60`, `agnostic_nms=True`, `conf*=0.13`).
  - **SHA-256:** `08628d43f9aef5a690549023c4de52767af5ec5e16a8b11e7b8db539dd29b534` (`81,957,926` bytes / `78.2 MiB`).
  - **Verified `own_val` (120 images: 77 pos + 43 empty, sweep `0.10..0.65` in `ml/evaluate_val.py`):**
    - `mAP@0.50 = 0.8966`, `mAP@0.50:0.95 = 0.6742`, `Macro F1 = 0.8900`, **`per_class_mae = 0.1104`**, `total_count_mae = 0.3417`, **`2 FP`** on 43 empty frames (`25` dense frames: recall `0.805`, `total_count_mae = 1.080`).
    - Per-class F1: `apple 0.8321`, `banana 0.8596`, `pear 0.9254`, `orange 0.9429`.
    - CPU latency (ONNX Runtime `1.32.0`, 30 images after 2 warmups): `351.0 ms` (Intel Core i5-14450HX).
  - **Noise, Empty Holdout & OOD checks:**
    - Synthetic 6-noise stress test (30 stratified `own_val` frames): `Noisy Macro F1 = 0.7164` (**`+8.00 п.п.`** vs Exp 6's `0.6363`; `Salt & Pepper 0.339 → 0.602`, `JPEG Q20 0.644 → 0.728`).
    - `empty_holdout_100`: **`2/100` (98% completely clean)**; `ood_sanity`: `0 FP` on juice carton and laptop screens; `external_ood_eval`: `31/36` (`293` fruits).
- **Clean Dataset & Splits Manifest:**
  - `configs/splits.csv` regenerated from clean `data/own_train` (`286` images, `1,054` boxes — including `6` dense store pallets + `4` empty vegetable negatives) + `data/own_val` (`120` images, `323` boxes) via `ml/audit_dataset.py --require-background --check-quotas` (`exit code 0`, `406` total own frames, `1,377` boxes, `0%` leakage, `0` banned images, portable relative POSIX paths).
  - Cleaned typo `IMG_3830` from `configs/banned_images.txt` (retaining exact 3 banned tokens: `IMG_3497`, `IMG_3829`, `IMG_3864`).
  - Built release archive `data/fruitcontrol_own_dataset_final.zip` (`110,494,763` bytes / `105.38 MiB`, `814` files: `train/`, `val/`, `data.yaml`, `splits.csv`, `0` banned).
- **Archived Training Logs & Evaluations in Git (`docs/artifacts/`):**
  - `docs/artifacts/training_logs/`: `exp1_stage1_results.csv` .. `exp5_results.csv`, `exp7_results.csv`.
  - `docs/artifacts/evaluations/`: `exp1-grid.json` .. `exp6_soup960.json`, `exp7_cand_c_soup960.json`, `exp3_vs_exp4_vs_exp5.json`.
  - `docs/artifacts/batch_infer/`: summary CSVs for Exp 3–7 (`empty_holdout_100` and `ood_sanity`).
- **Frontend B2B Polish & Canvas Readability (0 backend / `API_CONTRACT.md` changes):**
  - `App.tsx` & `UploadAndDemos.tsx`: global `Ctrl+V` clipboard image paste (`extractClipboardImageFile`) with safe text-input passthrough.
  - `DetectionViewport.tsx`, `StatsAndDisplayPlan.tsx`, `App.tsx`, `utils/export.ts`: unified pure `layoutDetectionLabels()` engine with 2D label collision avoidance & leader lines, two-layer rendering (double-contrast halo boxes underneath, pills on top), hover/click isolation (`pinnedIndex` + center dot), `"Полные"` (`#1 Яблоко 91%`) / `"Номера"` (`#1..#N`) mode toggle, synced with detections list and `downloadAnnotatedPng()`.
  - `HistoryPanel.tsx`: compact history summary strip (`Всего проверок`, `Всего учтено плодов`, 4 class counters, deficit fruit badge).
  - `NutritionPanel.tsx`: inline kilogram display (`0.60 кг`) next to grams + subtitle `Сверка массы по накладной (кг) и расчёт КБЖУ · USDA FoodData Central`.
  - `StatsAndDisplayPlan.tsx`: 2 display plan preset buttons (`Кофе-поинт 8/10/6/6` and `Приёмка корзины 15/18/12/12`).
  - Rebuilt `frontend/dist` (`npm --prefix frontend run build` clean, `0` `localhost` in `frontend/src/`).
- **Configs, Architecture Brief, Screenshots & Docs Synced:**
  - Added `docs/PRESENTATION_BRIEF.md` (9-slide developer-focused pitch blueprint, 3 code-verified Mermaid diagrams for architecture / ML anti-leakage pipeline / data structures, and 15 jury Q&A answers) and added a compact architecture Mermaid diagram to `README.md` Section 3.
  - `configs/backend.yaml`, `docs/EXPERIMENTS.md`, `README.md`, and 3 live UI screenshots + Error Analysis + `external_ood_36.jpg` in `docs/assets/` updated for Exp 7 Cand C Soup 70/30 @ 960 (`conf=0.13`).
  - All 3 release fields in `README.md` filled (`v1.0.0`, Yandex.Disk + GitHub Release URLs for `models/best.onnx`, Yandex.Disk URL for `fruitcontrol_own_dataset_final.zip`; `0` `TBD` remaining).
- **Next Steps:**
  1. Commit `feat/readme-and-assets`, push, open PR and merge into `main`.
  2. Create GitHub Release `v1.0.0` attaching `models/best.onnx`, switch repo to **Public**, verify incognito, submit URL before `21:00 5 Dec`.
  3. **Sun 6 Dec, 08:00–10:00:** Run frozen `models/best.onnx` (`--conf 0.13`) via `ml/batch_infer.py` on organizer hidden test.
