# Project Status (Agent Handoff)

- **Active Branch:** `feat/case-brief`
- **Last Working Milestone:** Official case spec analyzed; `docs/BRIEF.md`, `API_CONTRACT.md`, `docs/LABELING_PROTOCOL.md`, and `docs/EXPERIMENTS.md` updated for 4-class fruit detection + SQLite history + USDA KBJU + `Macro F1`/`Count MAE`.
- **Current Focus:** Shooting >=200 own photos (both teammates), preparing filtered LVIS + Open Images V7 open pool, and scaffolding FastAPI + SQLite backend.
- **Known Issues:** None (note: verify RTX 5060 cu128 smoke test on Windows; fallback to Kaggle T4x2 if cubin error occurs).
- **Next Action:**
  1. Merge `feat/case-brief` -> `main` via PR (so teammate pulls `BRIEF.md` and `API_CONTRACT.md`).
  2. Teammate (Branch `feat/backend-sqlite`): build FastAPI + SQLite history/export + Mock Mode + `pytest` (`04_backend_qa.md`) + RTX 5060 1-epoch smoke test.
  3. User (Branch `feat/open-data-audit`): run Open Images V7 + LVIS filter script & prepare audit/split pipeline for own 200+ photos (`02_ml_data_eval.md`).
