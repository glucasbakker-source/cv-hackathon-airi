# API Contract (FastAPI <-> React UI)

Base URL (local): `http://localhost:8000`
Built React UI (`frontend/dist`) is served at `/` by FastAPI (relative `/api/...` paths in frontend, 0 CORS issues).
Persistent storage: SQLite database `data/history.db` + saved JPEG scenes in `data/uploads/`.

Target classes (fixed order, YOLO class IDs `0..3`):
- `0`: `apple`
- `1`: `banana`
- `2`: `pear`
- `3`: `orange`

---

## 1. `GET /api/health`
Response `200 OK`:
```json
{
  "status": "ok",
  "mode": "onnx",
  "model_name": "best.onnx",
  "device": "cpu",
  "default_conf": 0.35,
  "iou_threshold": 0.50,
  "classes": ["apple", "banana", "pear", "orange"]
}
```
(`mode` is `"onnx"` when `models/best.onnx` is loaded, or `"mock"` during early integration.)

---

## 2. `POST /api/predict`
Request: `multipart/form-data`
- `file`: image (`image/jpeg`, `image/png`, `image/webp`, max 15 MB)
- `conf`: optional query float (`0.05..0.95`, default from config)

Response `200 OK`:
```json
{
  "image_width": 1280,
  "image_height": 720,
  "conf_used": 0.35,
  "latency_ms": 34.2,
  "total_objects": 3,
  "counts": {
    "apple": 1,
    "banana": 2,
    "pear": 0,
    "orange": 0
  },
  "detections": [
    {
      "class_id": 0,
      "class_name": "apple",
      "confidence": 0.88,
      "bbox_xyxy": [120, 80, 310, 490]
    }
  ],
  "nutrition_reference": {
    "source": "USDA FoodData Central",
    "per_100g": {
      "apple": {"kcal": 52, "protein": 0.3, "fat": 0.2, "carbs": 13.8, "typical_unit_g": 180},
      "banana": {"kcal": 89, "protein": 1.1, "fat": 0.3, "carbs": 22.8, "typical_unit_g": 120},
      "pear": {"kcal": 57, "protein": 0.4, "fat": 0.1, "carbs": 15.2, "typical_unit_g": 175},
      "orange": {"kcal": 47, "protein": 0.9, "fat": 0.1, "carbs": 11.8, "typical_unit_g": 150}
    }
  },
  "warnings": []
}
```
Errors:
- `400 Bad Request`: corrupted/unsupported image or file > 15 MB.
- `422 Unprocessable Entity`: `conf` outside `[0.05, 0.95]`.

Notes:
- Always apply `ImageOps.exif_transpose(img).convert("RGB")` before inference.
- `counts` ALWAYS contains all 4 keys (`apple`, `banana`, `pear`, `orange`).
- If mean image brightness (grayscale 0–255) < 55, append `"Low lighting detected — detection confidence may be reduced"` to `warnings`.

---

## 3. Persistent History & Export (SQLite)

### 3.1 `POST /api/history`
Saves a selected scene to SQLite (`data/history.db`) + stores EXIF-normalized JPEG in `data/uploads/`.
Request: `multipart/form-data`
- `file`: image (`image/jpeg`, `image/png`, `image/webp`, max 15 MB)
- `payload`: JSON string:
```json
{
  "conf_used": 0.35,
  "image_width": 1280,
  "image_height": 720,
  "latency_ms": 34.2,
  "counts": {"apple": 1, "banana": 2, "pear": 0, "orange": 0},
  "detections": [
    {"class_id": 0, "class_name": "apple", "confidence": 0.88, "bbox_xyxy": [120, 80, 310, 490]}
  ],
  "warnings": [],
  "portion_grams": {"apple": 180, "banana": 240, "pear": 0, "orange": 0},
  "note": "Kitchen table evening"
}
```
Response `201 Created`:
```json
{
  "id": 1,
  "created_at": "2026-12-05T11:30:00Z",
  "image_url": "/api/history/1/image",
  "conf_used": 0.35,
  "total_objects": 3,
  "counts": {"apple": 1, "banana": 2, "pear": 0, "orange": 0},
  "note": "Kitchen table evening"
}
```

### 3.2 `GET /api/history`
Lists saved scenes (newest first) — persists across server/browser restarts.
Response `200 OK`:
```json
{
  "items": [
    {
      "id": 1,
      "created_at": "2026-12-05T11:30:00Z",
      "image_url": "/api/history/1/image",
      "conf_used": 0.35,
      "total_objects": 3,
      "counts": {"apple": 1, "banana": 2, "pear": 0, "orange": 0},
      "note": "Kitchen table evening"
    }
  ]
}
```

### 3.3 `GET /api/history/{record_id}`
Returns the full saved scene (for reopening with boxes and stats after restart).
Response `200 OK`: full record including `id`, `created_at`, `image_url`, `image_width`, `image_height`, `conf_used`, `latency_ms`, `total_objects`, `counts`, `detections`, `warnings`, `portion_grams`, `note`.
Error: `404 Not Found` if record does not exist.

### 3.4 `GET /api/history/{record_id}/image`
Returns stored image (`image/jpeg`). Error: `404 Not Found`.

### 3.5 `DELETE /api/history/{record_id}`
Deletes record from SQLite and removes image file from disk.
Response `200 OK`: `{"deleted": true, "id": 1}`. Error: `404 Not Found`.

### 3.6 `GET /api/history/export`
Query params:
- `format`: `"json"` or `"csv"` (required; invalid -> `422`)
- `ids`: optional comma-separated list of record IDs (e.g. `ids=1,3`). If omitted, exports full history.

Response `200 OK`:
- `format=json`: `application/json` attachment (`fruit_history.json`) with array of full records.
- `format=csv`: `text/csv; charset=utf-8` attachment (`fruit_history.csv`) with columns:
  `id,created_at,conf_used,total_objects,apple,banana,pear,orange,detections_json,note`

---

## 4. `GET /api/model-info`
Response `200 OK`:
```json
{
  "architecture": "YOLO26s (ONNX, NMS one-to-many)",
  "classes": ["apple", "banana", "pear", "orange"],
  "conf_threshold": 0.35,
  "iou_threshold": 0.50,
  "hardware_specs": "To be filled",
  "avg_cpu_latency_ms": 0.0,
  "metrics_own_val": {
    "sample_count": 50,
    "mAP50": 0.0,
    "mAP50_95": 0.0,
    "macro_f1": 0.0,
    "count_mae": 0.0,
    "per_class": {
      "apple": {"precision": 0.0, "recall": 0.0, "f1": 0.0},
      "banana": {"precision": 0.0, "recall": 0.0, "f1": 0.0},
      "pear": {"precision": 0.0, "recall": 0.0, "f1": 0.0},
      "orange": {"precision": 0.0, "recall": 0.0, "f1": 0.0}
    }
  },
  "metrics_organizer_test": null,
  "limitations": [
    "To be filled after Error Analysis on own_val"
  ]
}
```
