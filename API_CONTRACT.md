# API Contract (FastAPI <-> React UI)

Base URL (local): `http://localhost:8000`
Built React UI (`frontend/dist`) is served at `/` by FastAPI (relative `/api/...` paths in frontend, 0 CORS issues).

## 1. `GET /api/health`
Response `200 OK`:
```json
{
  "status": "ok",
  "model_name": "best.onnx",
  "device": "cpu",
  "default_conf": 0.25
}
```

## 2. `POST /api/predict`
Request: `multipart/form-data`
- `file`: image (`image/jpeg`, `image/png`, `image/webp`, max 15 MB)
- `conf`: optional query float (`0.05..0.95`, default from config)

Response `200 OK`:
```json
{
  "image_width": 1280,
  "image_height": 720,
  "conf_used": 0.25,
  "latency_ms": 34.2,
  "counts": {
    "class_0": 1,
    "class_1": 2
  },
  "detections": [
    {
      "class_id": 0,
      "class_name": "class_0",
      "confidence": 0.88,
      "bbox_xyxy": [120, 80, 310, 490]
    }
  ],
  "warnings": []
}
```
Errors:
- `400 Bad Request`: corrupted/unsupported image or file > 15 MB.
- `422 Unprocessable Entity`: `conf` outside `[0.05, 0.95]`.

## 3. `GET /api/model-info`
Response `200 OK`:
```json
{
  "architecture": "YOLO26n (ONNX)",
  "metrics_test": {
    "mAP50": 0.0,
    "mAP50_95": 0.0,
    "precision": 0.0,
    "recall": 0.0,
    "f1": 0.0
  },
  "limitations": [
    "To be filled after Error Analysis on val"
  ]
}
```
