# Project Status (Agent Handoff)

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
