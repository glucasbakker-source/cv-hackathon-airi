# Таблица экспериментов

Все эксперименты оцениваются на **едином изолированном `own_val`** (`120` собственных фото: `77` с фруктами + `43` пустых, `IoU = 0.50`, `seed = 42`, `NMS IoU = 0.60`).

| Exp | Model | Data | Epochs | imgsz | conf* | mAP@0.5 | mAP@0.5:0.95 | Macro F1 | Count MAE | CPU ms | Notes |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| Exp 1 (Baseline v1) | YOLO26s (2-stage, `AdamW`) | `open_pool` (291 OIV7) + `own_train` (225, ×2) → fine-tune `own_train` (225) | 40 + 25 | 640 | pending | **0.829** | **0.603** | pending | pending | **47.1** | RTX 5060 (`cu130`), Core i5-14450HX CPU ONNX, PT/ONNX parity OK (`runs/train-pipeline/train-xrou_bqc/`) |
