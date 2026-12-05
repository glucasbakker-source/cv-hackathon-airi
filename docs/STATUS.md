# Project Status (Agent Handoff)

- **Active branch** `feat/exp4-polish`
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
- **Current champion** is Exp 4 (`YOLO26m`, ONNX 800×800) in `models/best.onnx`, with `conf=0.12` and embedded class-agnostic NMS at `iou=0.60`. The deployed SHA-256 matches `model_sha256` in `runs/evaluations/exp4.json`.
- **SHA-256** `3044316db50ea11e262681df1020222d59e59dc8822118d7c432937724c07a62`
- ONNX weights are stored outside Git. On another machine, install the Exp 4 export as `models/best.onnx` and verify the SHA-256 above before running inference.
- On 120 `own_val` images, Exp 4 scored mAP50 0.8707, mAP50:95 0.6419, Macro F1 0.8541 and Count MAE 0.4833, with 2 false boxes on 43 empty images and 215.95 ms mean CPU latency. The backend config uses the full-precision report values. [Experiment comparison](EXPERIMENTS.md)
- **Organizer evaluation** is scheduled for Sun 6 Dec 2026, 08:00–10:00 Moscow time. Replace `ORGANIZER_IMAGES` with the supplied hidden-test image directory and run the frozen model once. Results go to a new folder under `runs/batch-infer/`.

```powershell
uv run python ml/batch_infer.py "ORGANIZER_IMAGES" --model models/best.onnx --conf 0.12
```

## Screen photo review, 5 December 2026

- All 16 photos in `data/raw_screens_train` (11–26) show fruit on one laptop display. Some also show juice packaging. Each qualifies for an empty YOLO label when added to training alongside real-fruit positives.
- During this review, Exp 3 at 800 px, `conf=0.34` and `iou=0.60` produced 11 false boxes on 7 of these 16 training photos (6 banana, 3 apple, 2 orange).
- In `data/raw_ood_sanity`, photos 1–5 show a laptop screen and 6–10 show physical fruit. All 26 raw files have distinct SHA-256 hashes, with zero byte matches against the existing own train/val and three open image pools. Exam photo 5 and training photo 24 display the same source picture of oranges. Exam photos 1–5 also reuse the laptop and cat-patterned backdrop visible in `data/own_train/images/tr_pos_IMG_3418.jpg`.
- The current exam supports a small sanity check. For an independent phone-screen evaluation, capture new exam scenes on phones with separate source pictures. Include both a screen by itself and real fruit beside the screen. Keep exam images out of fitting and threshold selection.

### Smartphone photos for Exp 4

- Reviewed 17 smartphone photos (1920 × 2560). Copied 12 into `data/raw_screens_train` for automatic empty labels. Accepted photo numbers from the 11-10-24 series were 3–10, 13, 14, 16, and 17. The folder now contains 28 JPEGs, including the original 16 laptop photos.
- Held back 1 and 2 (same banana image as exam 5 from 11-23-31), 11 (same pear image as exam 3 from 10-42-25), 12 (same pears as exam 1 and 2 from 11-23-31), and 15 (same apples as exam 4 from 11-23-31). The banana image also appears in the existing laptop training photo 19 from 10-42-26.
- Verified the SHA-256 fingerprints of `data/own_val` (120 images and their labels) and `data/raw_ood_sanity` before and after copying. The exam directory has 15 JPEGs (9 screen-only, 5 with physical fruit, and 1 mixed).
- Created `send_to_friend.zip` at the repository root with the 225 training and 120 validation image–label pairs, the 28 raw screen training photos, and `labels.txt`. Verified every ZIP entry against the source file using SHA-256.

## Exp 4, 5 December 2026

- Created `feat/exp4-polish` from updated `main` at `3a172c9`. `data/exp4_patch_for_gleb.zip` is the verified copy of the supplied archive. The four extracted directories contain 246 own train, 66 hard negative, 100 empty holdout, and 15 OOD images. Files numbered 3497, 3829, and 3864 were absent. `runs/backup_own_train_exp3/` preserves the previous 225 training pairs. `models/exp3_best.onnx` retains the previous deployment weights.
- `runs/exp4-dataset-audit.json` records zero exact image overlap between training pools and the three evaluation sets. Visual review found that a fruit picture on an OOD laptop screen also appears on a separate hard-negative training photo. Treat OOD as a diagnostic for these scenes.
- `configs/exp4.yaml` starts from `runs/train-pipeline/exp3-dxh0uwfm/champion/weights/best.pt`, with seed 42 supplied by the training script. Each epoch used 1,592 samples (738 own, 854 open including the hard negatives, and 412 empty across both sources). All 18 epochs completed at 800 px and batch 8 on the RTX 5060 Laptop. The selected checkpoint is `runs/train-pipeline/exp3-5dmuaxh6/champion/weights/best.pt`. Export to `models/exp4_best.onnx` passed PyTorch/ONNX parity on three images. See `runs/exp4-training.log`.
- On 120 `own_val` frames, Exp 3 and Exp 4 respectively scored 0.8417 and 0.8707 mAP50, 0.5582 and 0.6419 mAP50:95, 0.8467 and 0.8337 Macro F1, and 0.5000 and 0.5583 total Count MAE. Exp 4 selected `conf=0.20` at the lower bound of the validation sweep. Exp 3 used `conf=0.34`. Mean CPU latency across the same 30 warmed-up frames was 215.91 ms and 216.19 ms.
- Exp 3 and Exp 4 produced 3 and 2 false boxes on 43 empty `own_val` frames, 9 and 6 on the empty holdout, and 12 and 0 on the nine OOD frames without physical fruits. On `va_pos_IMG_1617.jpg`, the cap's apple score dropped from 0.6375 to 0.0086, and matched bananas dropped from six to five. Full comparison and per-frame OOD predictions are in `runs/evaluations/exp3_vs_exp4.json`. Cap overlays are in `runs/error_analysis/exp4_white_cap/`.
- Verified SHA-256 for all 240 `own_val` files and the then-deployed Exp 3 ONNX against their pre-run values.

### Expanded Exp 4 threshold sweep

- Re-evaluated the same ONNX on 120 `own_val` frames across 0.10–0.65. The validation rule selected 0.12, which also reached peak Macro F1 (0.8541). Count MAE was 0.4833, with two false detections on 43 empty validation frames. `runs/evaluations/exp4.json` and `runs/error_analysis/exp4/` now use this sweep. The earlier comparison above used 0.20.
- At 0.12, the 100 empty holdout images produced six false detections and the nine screen-only OOD frames produced one. The cap's apple score was 0.0086 and five of the six bananas matched. `runs/evaluations/exp4_threshold_comparison.json` records all seven diagnostic thresholds.
- The final `ml/batch_infer.py` smoke run with `models/best.onnx` and `conf=0.12` processed all 15 OOD images and exported 37 detections to `runs/batch-infer/batch-nx0i0t0m/`.
- Final checks passed with `uv run ruff check .` and `uv run pytest -v` (33 passed).
- On the 25 validation frames with at least six labeled fruits, Exp 3 matched 149/200 fruits and Exp 4 matched 150/200. Count MAE on this subset was 1.56 and 1.48 respectively. See the [Exp 4 training report](EXP4_TRAINING_REPORT.md) for the subset definition and proposed follow-up.
