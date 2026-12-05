import csv
import io
import json
import platform
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from time import perf_counter
from typing import Annotated, Literal, get_args

import yaml
from fastapi import (
    APIRouter,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi import Path as PathParam
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, ImageStat
from pydantic import (
    BaseModel,
    Field,
    FiniteFloat,
    NonNegativeInt,
    PositiveInt,
    ValidationError,
)

from app.db import History, summary
from ml.onnx_input import onnx_imgsz

ROOT = Path(__file__).resolve().parents[1]
Fruit = Literal["apple", "banana", "pear", "orange"]
CLASSES = get_args(Fruit)
MAX_IMAGE_BYTES = 15 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
LOW_LIGHT = "Low lighting detected — detection confidence may be reduced"
NUTRITION = {
    "source": "USDA FoodData Central",
    "per_100g": {
        "apple": {
            "kcal": 52,
            "protein": 0.3,
            "fat": 0.2,
            "carbs": 13.8,
            "typical_unit_g": 180,
        },
        "banana": {
            "kcal": 89,
            "protein": 1.1,
            "fat": 0.3,
            "carbs": 22.8,
            "typical_unit_g": 120,
        },
        "pear": {
            "kcal": 57,
            "protein": 0.4,
            "fat": 0.1,
            "carbs": 15.2,
            "typical_unit_g": 175,
        },
        "orange": {
            "kcal": 47,
            "protein": 0.9,
            "fat": 0.1,
            "carbs": 11.8,
            "typical_unit_g": 150,
        },
    },
}
RecordId = Annotated[int, PathParam(ge=-(2**63), le=2**63 - 1)]
NonNegativeFloat = Annotated[FiniteFloat, Field(ge=0)]


class Counts(BaseModel):
    apple: NonNegativeInt
    banana: NonNegativeInt
    pear: NonNegativeInt
    orange: NonNegativeInt


class Portions(BaseModel):
    apple: NonNegativeFloat
    banana: NonNegativeFloat
    pear: NonNegativeFloat
    orange: NonNegativeFloat


class Detection(BaseModel):
    class_id: Annotated[int, Field(ge=0, le=3)]
    class_name: Fruit
    confidence: Annotated[float, Field(ge=0, le=1)]
    bbox_xyxy: tuple[FiniteFloat, FiniteFloat, FiniteFloat, FiniteFloat]


class ScenePayload(BaseModel):
    conf_used: Annotated[float, Field(ge=0.05, le=0.95)]
    image_width: PositiveInt
    image_height: PositiveInt
    latency_ms: NonNegativeFloat
    counts: Counts
    detections: list[Detection]
    warnings: list[str]
    portion_grams: Portions
    note: str = ""


def normalized_image(file: UploadFile) -> Image.Image:
    stream = file.file
    if stream.seek(0, io.SEEK_END) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Image exceeds 15 MB")
    image_format = IMAGE_TYPES.get(file.content_type)
    if image_format is None:
        raise HTTPException(400, "Expected a JPEG, PNG or WebP image")
    try:
        stream.seek(0)
        with Image.open(stream, formats=[image_format]) as img:
            img.verify()
        stream.seek(0)
        with Image.open(stream, formats=[image_format]) as img:
            return ImageOps.exif_transpose(img).convert("RGB")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(400, "Corrupted or unsupported image") from exc


def mock_detections(image: Image.Image, conf: float) -> list[dict]:
    # Deterministic boxes for exercising the UI before trained weights arrive.
    boxes = [(0, 0.88, (0.1, 0.2, 0.4, 0.8)), (1, 0.72, (0.5, 0.1, 0.9, 0.6))]
    return [
        {
            "class_id": index,
            "class_name": CLASSES[index],
            "confidence": score,
            "bbox_xyxy": [
                x1 * image.width,
                y1 * image.height,
                x2 * image.width,
                y2 * image.height,
            ],
        }
        for index, score, (x1, y1, x2, y2) in boxes
        if score >= conf
    ]


def detect(
    model, image: Image.Image, conf: float, iou: float, imgsz: int | tuple[int, int]
) -> list[dict]:
    result = model.predict(
        image, imgsz=imgsz, conf=conf, iou=iou, device="cpu", nms=True, rect=False, verbose=False
    )[0]
    boxes = result.boxes
    return [
        {
            "class_id": int(index),
            "class_name": CLASSES[int(index)],
            "confidence": score,
            "bbox_xyxy": coords,
        }
        for index, score, coords in zip(
            boxes.cls.tolist(), boxes.conf.tolist(), boxes.xyxy.tolist()
        )
        if 0 <= index < len(CLASSES)
    ]


api = APIRouter(prefix="/api")


@api.get("/health")
def health(request: Request):
    state = request.app.state
    return {
        "status": "ok",
        "mode": "onnx" if state.model is not None else "mock",
        "model_name": state.model_path.name,
        "device": "cpu",
        "classes": CLASSES,
        "default_conf": state.config["default_conf"],
        "iou_threshold": state.config["iou_threshold"],
    }


@api.post("/predict")
def predict(
    request: Request,
    file: Annotated[UploadFile, File()],
    conf: Annotated[float | None, Query(ge=0.05, le=0.95)] = None,
):
    start = perf_counter()
    state = request.app.state
    threshold = state.config["default_conf"] if conf is None else conf
    with normalized_image(file) as image:
        if state.model is None:
            detections = mock_detections(image, threshold)
        else:
            with state.model_lock:
                detections = detect(
                    state.model, image, threshold, state.config["iou_threshold"], state.imgsz
                )
        warnings = (
            [LOW_LIGHT] if ImageStat.Stat(image.convert("L")).mean[0] < 55 else []
        )
        width, height = image.size
    counts = dict.fromkeys(CLASSES, 0)
    for detection in detections:
        counts[detection["class_name"]] += 1
    return {
        "image_width": width,
        "image_height": height,
        "conf_used": threshold,
        "latency_ms": round((perf_counter() - start) * 1000, 3),
        "total_objects": len(detections),
        "counts": counts,
        "detections": detections,
        "nutrition_reference": NUTRITION,
        "warnings": warnings,
    }


@api.post("/history", status_code=201)
def save_scene(
    request: Request,
    file: Annotated[UploadFile, File()],
    payload: Annotated[str, Form()],
):
    try:
        scene = ScenePayload.model_validate_json(payload)
    except ValidationError as exc:
        raise HTTPException(
            422, exc.errors(include_input=False, include_context=False)
        ) from exc
    with normalized_image(file) as image:
        if image.size != (scene.image_width, scene.image_height):
            raise HTTPException(422, "Scene dimensions must match the oriented image")
        return summary(
            request.app.state.history.save(scene.model_dump(mode="json"), image)
        )


@api.get("/history")
def list_history(request: Request):
    return {
        "items": [summary(record) for record in request.app.state.history.records()]
    }


@api.get("/history/export")
def export_history(
    request: Request, format: Literal["json", "csv"], ids: str | None = None
):
    selected = None
    if ids is not None:
        try:
            selected = [int(part) for part in ids.split(",")]
        except ValueError as exc:
            raise HTTPException(422, "Expected comma-separated record IDs") from exc
    records = request.app.state.history.records(selected)
    headers = {"Content-Disposition": f'attachment; filename="fruit_history.{format}"'}
    if format == "json":
        return JSONResponse(records, headers=headers)
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        [
            "id",
            "created_at",
            "conf_used",
            "total_objects",
            *CLASSES,
            "detections_json",
            "note",
        ]
    )
    for record in records:
        writer.writerow(
            [
                record["id"],
                record["created_at"],
                record["conf_used"],
                record["total_objects"],
                *(record["counts"][name] for name in CLASSES),
                json.dumps(record["detections"], ensure_ascii=False),
                record["note"],
            ]
        )
    return Response(
        output.getvalue(), media_type="text/csv; charset=utf-8", headers=headers
    )


@api.get("/history/{record_id}")
def get_scene(request: Request, record_id: RecordId):
    record = request.app.state.history.get(record_id)
    if record is None:
        raise HTTPException(404, "Scene not found")
    return record


@api.get("/history/{record_id}/image", response_class=Response)
def get_image(request: Request, record_id: RecordId):
    data = request.app.state.history.read_image(record_id)
    if data is None:
        raise HTTPException(404, "Image not found")
    return Response(data, media_type="image/jpeg")


@api.delete("/history/{record_id}")
def delete_scene(request: Request, record_id: RecordId):
    if not request.app.state.history.delete(record_id):
        raise HTTPException(404, "Scene not found")
    return {"deleted": True, "id": record_id}


@api.get("/model-info")
def model_info(request: Request):
    config = request.app.state.config
    return {
        **config["model_info"],
        "classes": CLASSES,
        "conf_threshold": config["default_conf"],
        "iou_threshold": config["iou_threshold"],
        "hardware_specs": f"{platform.system()} {platform.machine()}, {platform.processor()}",
    }


def create_app(
    root: Path = ROOT, config_path: Path = ROOT / "configs/backend.yaml"
) -> FastAPI:
    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    model_path = root / config["model"]

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        state = application.state
        state.config = config
        state.history = History(root / config["database"], root / config["uploads"])
        state.history.initialize()
        state.model_path = model_path
        state.model = None
        if model_path.is_file():
            from ultralytics import YOLO

            state.model = YOLO(str(model_path), task="detect")
            state.model_lock = Lock()
            state.imgsz = onnx_imgsz(model_path)
            height, width = (state.imgsz, state.imgsz) if isinstance(state.imgsz, int) else state.imgsz
            with Image.new("RGB", (width, height)) as warmup:
                for _ in range(2):
                    detect(
                        state.model,
                        warmup,
                        config["default_conf"],
                        config["iou_threshold"],
                        state.imgsz,
                    )
        try:
            yield
        finally:
            state.model = None

    application = FastAPI(lifespan=lifespan)
    application.include_router(api)
    dist = root / config["frontend_dist"]
    if dist.is_dir():
        application.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    return application


app = create_app()
