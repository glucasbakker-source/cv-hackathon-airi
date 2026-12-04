# Project Status (Agent Handoff)

## ML pipeline handoff · 2026-12-05

`feat/train-pipeline` starts at `8a6e132`, the merge of `feat/backend-sqlite` into `main`.

[ML implementation report and remaining work (in Russian)](ML_PIPELINE_REPORT.md)

- **Open Images train pool.** `uv run python ml/download_open_pool.py` prepared
  291 matched JPEG/YOLO-label pairs in `data/open_pool`. There are 98 empty labels
  (18 fruit depictions and 80 distractors). Counts by class are 89 apple photos
  (169 boxes), 17 banana (64 boxes), 34 pear (61 boxes), and 60 orange (125 boxes).
  A photo can count toward several classes. Apple, banana, and pear exhausted the
  eligible photos in the two CSVs. One source with a `.jpg` name was MPO and a reserve JPEG
  filled its slot. Only public Open Images validation/test box CSVs were fetched for
  the pool. See [Open Images V7 downloads and data formats](https://storage.googleapis.com/openimages/web/download_v7.html).
- **Training.** Prepare `data/own_train/{images,labels}` and `data/own_val/{images,labels}`
  using the scene split in `docs/LABELING_PROTOCOL.md`, then run
  `uv run python ml/train_yolo26.py`. The defaults in `configs/train.yaml` use 40 epochs
  on open data plus two copies of `own_train`, then 25 epochs on `own_train` starting
  from the best first-stage checkpoint. The script stages copies in `runs/`, checks for
  byte-identical training/validation photos, compares the stages on `own_val`, and writes
  the verified ONNX to `models/best.onnx`. Both stages were tested at one epoch each in
  an isolated fixture. `data/row_own` contains 1,092 source photos, mostly HEIC, with no
  label files found there. The prepared `own_train` and `own_val` are absent, so the
  production ONNX, validation metrics, and frozen confidence threshold are pending.
- **CUDA smoke.** `uv run python ml/train_yolo26.py --smoke-test` completed on RTX 5060 Laptop,
  PyTorch `2.14.1+cu130`, and exported a simplified ONNX with embedded NMS at `IoU=0.60`.
  PyTorch/ONNX parity passed on three synthetic frames with one matched detection. Mean
  ONNX Runtime CPU latency was 5.8 ms at 160 × 160 after two warmups on Core i5-14450HX.
  The [smoke ONNX](../runs/train-pipeline/smoke-vznpskmn/smoke/weights/best.onnx) is under `runs/`.
- **Organizer batch.** Run `uv run python ml/batch_infer.py ORGANIZER_IMAGES --model models/best.onnx --conf CONF`
  with the value frozen after tuning on `own_val`. The export supports thresholds from
  0.001. Results include YOLO labels with confidence, `predictions.json` (COCO-like),
  `summary.csv`, and `visualizations/` under a fresh `runs/batch-infer` directory or
  `--output`. The smoke ONNX batch verified EXIF rotation, duplicate stems and error
  reporting for a corrupt input. Organizer photos and metrics remain pending.
- **QA.** `uv run ruff check .` and `uv run pytest -v` passed (18 tests).

## Backend handoff · 2026-12-04

[Backend implementation and QA report (in Russian)](BACKEND_QA_REPORT.md)

The backend is ready for UI integration on `feat/backend-sqlite`. Run
`uv run uvicorn app.main:app --port 8000` from the repository root.
`GET /api/health` returned HTTP 200 in mock mode. Placing the trained model at
`models/best.onnx` and restarting enables CPU inference. The server loads the
model once and warms it up on two 640 × 640 RGB images.

- **GPU for training.** Windows identified an NVIDIA GeForce RTX 5060 Laptop GPU
  with driver 621.40. Under Python 3.11.18 and PyTorch `2.14.1+cu130`,
  `torch.cuda.is_available()` returned `True`. The requested 16 × 16 matrix
  multiplication returned `tensor(0.0089, device='cuda:0')`. Use the local GPU
  for the first training run. This check covered a CUDA computation only.
- **API and storage.** Prediction normalizes EXIF and RGB, includes all four
  fruit counts and USDA values, and flags mean grayscale brightness below 55.
  Selected scenes persist in `data/history.db` with JPEGs in `data/uploads/`.
  History supports reopening, deletion and full or selected CSV/JSON exports.
  The server mounts the built UI at `/` when `frontend/dist` exists.
- **QA.** `uv run ruff check .` passed. `uv run pytest -v` passed all 18 tests.
  Coverage includes EXIF JPEG, RGBA PNG, WebP, upload and threshold boundaries,
  restart persistence, image cleanup, export contents and static route ordering.
  A separate CPU smoke test loaded a temporary ONNX fixture through Ultralytics
  and returned the expected pear box and confidence of 0.875 via `/api/predict`.
- **Model handoff.** The trained `best.onnx` is pending. CPU latency and validation
  metrics in `configs/backend.yaml` are placeholders. Fill them after evaluating
  the trained model on `own_val`. Organizer test metrics remain `null`.
- **Data work.** Continue collecting at least 200 own photos and preparing the
  LVIS and Open Images V7 pool on `feat/open-data-audit` under the split rules
  in `docs/BRIEF.md`.

## Product concept for the pitch · 2026-12-04

Proposed pilot: a university cafeteria that displays whole fruit in a single
layer. The shift worker photographs the display before a break, checks the
visible counts and saves a dated record for the shift lead. A proposed UI
feature would compare the four counts with targets set by the shift lead and
show how many pieces of each fruit to add. This feature is at the idea stage.
Pilot measures: time per display check and agreement with a manual count.
