# Project Rules for AI Coding Agents (Antigravity & Codex)

## Core Stack
- Python 3.11 (`uv`), Ultralytics YOLO26 (`YOLO("models/best.onnx", task="detect")` + `ImageOps.exif_transpose(img).convert("RGB")`), FastAPI, React + Vite + Tailwind CSS.
- Pretrained starter weights cache (outside Git): `C:\Hackathon\weights_cache\`.

## Repository Layout
- `ml/` — data audit (`audit_dataset.py`), zero-leakage group split, training, threshold tuning (`tune_threshold.py`), error analysis, ONNX export.
- `app/` — FastAPI backend serving `/api/*` and static `frontend/dist` at `/` (single port, 0 CORS issues).
- `frontend/` — React + Vite + Tailwind UI.
- `configs/` — YAML configs (model path, classes, thresholds).
- `models/` — `best.onnx` / `best.pt` (ignored by Git).
- `tests/` — `pytest` suite (dataset leakage check, postprocessing, API tests).
- `docs/` — `STATUS.md`, `LABELING_PROTOCOL.md`, `EXPERIMENTS.md`, case specs.

## Hard Rules (MUST FOLLOW)
1. NEVER push or commit directly to `main`. Always work on a `feat/...` or `fix/...` branch and merge via Pull Request.
2. Strictly follow endpoints, params, and JSON schemas in `API_CONTRACT.md`.
3. NEVER leak `test` data into training or threshold tuning. Tune `conf` strictly on `val`; run `test` evaluation only once at the end.
4. Fixed `seed=42` in all split/training scripts. Never hardcode local absolute paths (read from `configs/`).
5. Before handing off between Antigravity and Codex (or ending a session), update `docs/STATUS.md`.
6. NEVER run destructive `git clean -fd` (use `git stash push -u` instead to preserve untracked datasets/weights).
7. Before committing, always run `uv run ruff check .` and `uv run pytest -v`.
