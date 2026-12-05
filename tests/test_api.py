import csv
import io
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import yaml
from fastapi.testclient import TestClient
from onnx import TensorProto, helper, save_model
from PIL import Image

from app.main import create_app
from ml.onnx_input import DEFAULT_IMGSZ

CLASSES = ["apple", "banana", "pear", "orange"]
LOW_LIGHT = "Low lighting detected — detection confidence may be reduced"
CONFIG_PATH = Path(__file__).resolve().parents[1] / "configs" / "backend.yaml"
CONFIG = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8"))


def photo(fmt="JPEG", *, mode="RGB", color="white", orientation=None):
    buffer = io.BytesIO()
    options = {}
    if orientation is not None:
        exif = Image.Exif()
        exif[274] = orientation
        options["exif"] = exif
    with Image.new(mode, (24, 12), color) as img:
        img.save(buffer, fmt, **options)
    return f"scene.{fmt.lower()}", buffer.getvalue(), Image.MIME[fmt]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ultralytics", None)
    with TestClient(create_app(root=tmp_path)) as http:
        yield http


def save(http, upload, note):
    prediction = http.post("/api/predict", files={"file": upload})
    assert prediction.status_code == 200, prediction.text
    payload = {
        **prediction.json(),
        "portion_grams": dict.fromkeys(CLASSES, 0),
        "note": note,
    }
    payload["portion_grams"]["apple"] = 87.5
    response = http.post(
        "/api/history", files={"file": upload}, data={"payload": json.dumps(payload)}
    )
    assert response.status_code == 201, response.text
    return response.json(), payload


def test_mock_health_and_model_info(client):
    assert client.get("/api/health").json() == {
        "status": "ok",
        "mode": "mock",
        "model_name": Path(CONFIG["model"]).name,
        "device": "cpu",
        "default_conf": CONFIG["default_conf"],
        "iou_threshold": CONFIG["iou_threshold"],
        "classes": CLASSES,
    }
    info = client.get("/api/model-info").json()
    assert info["classes"] == CLASSES
    assert info["conf_threshold"] == CONFIG["default_conf"]
    assert info["iou_threshold"] == CONFIG["iou_threshold"]
    for field, expected in CONFIG["model_info"].items():
        assert info[field] == expected
    assert client.get("/").status_code == 404


@pytest.mark.parametrize(
    ("upload", "size", "warnings"),
    [
        (photo(orientation=6), (12, 24), []),
        (photo("PNG", mode="RGBA", color=(54, 54, 54, 128)), (24, 12), [LOW_LIGHT]),
        (photo("WEBP", color=(55, 55, 55)), (24, 12), []),
    ],
)
def test_predict(client, upload, size, warnings):
    response = client.post("/api/predict", files={"file": upload})
    assert response.status_code == 200, response.text
    result = response.json()
    assert (result["image_width"], result["image_height"]) == size
    assert result["warnings"] == warnings
    assert result["conf_used"] == CONFIG["default_conf"]
    assert result["latency_ms"] >= 0
    assert list(result["counts"]) == CLASSES
    assert (
        len(result["detections"])
        == result["total_objects"]
        == sum(result["counts"].values())
    )
    assert result["nutrition_reference"]["source"] == "USDA FoodData Central"
    assert set(result["nutrition_reference"]["per_100g"]) == set(CLASSES)
    assert result["nutrition_reference"]["per_100g"]["banana"]["kcal"] == 89
    for detection in result["detections"]:
        assert detection["class_name"] == CLASSES[detection["class_id"]]
        assert detection["confidence"] >= result["conf_used"]
        x1, y1, x2, y2 = detection["bbox_xyxy"]
        assert 0 <= x1 < x2 <= size[0]
        assert 0 <= y1 < y2 <= size[1]


@pytest.mark.parametrize("conf", ["0.049", "0.951", "abc", "NaN"])
def test_bad_conf(client, conf):
    response = client.post(
        "/api/predict", params={"conf": conf}, files={"file": photo()}
    )
    assert response.status_code == 422


@pytest.mark.parametrize("conf", [0.05, 0.95])
def test_conf_boundaries(client, conf):
    result = client.post(
        "/api/predict", params={"conf": conf}, files={"file": photo()}
    ).json()
    assert result["conf_used"] == conf
    if conf == 0.95:
        assert result["counts"] == dict.fromkeys(CLASSES, 0)


@pytest.mark.parametrize(
    "upload",
    [
        ("bad.jpg", b"broken", "image/jpeg"),
        ("fake.png", photo("BMP")[1], "image/png"),
        photo("BMP"),
    ],
)
def test_unsupported_or_corrupt(client, upload):
    assert client.post("/api/predict", files={"file": upload}).status_code == 400


def test_size_limit(client):
    name, data, mime = photo()
    at_limit = data.ljust(15 * 1024 * 1024, b"\x00")
    assert (
        client.post("/api/predict", files={"file": (name, at_limit, mime)}).status_code
        == 200
    )
    assert (
        client.post(
            "/api/predict", files={"file": (name, at_limit + b"!", mime)}
        ).status_code
        == 400
    )


def test_persistent_history_images_export_and_delete(tmp_path):
    note = 'Груша, "Конференция"\nвечером'
    with TestClient(create_app(root=tmp_path)) as first:
        item, payload = save(first, photo(orientation=6), note)
        second, _ = save(first, photo("PNG", mode="RGBA"), "second")
    assert (tmp_path / "data/history.db").read_bytes().startswith(b"SQLite format 3")
    uploads = tmp_path / "data/uploads"
    assert len(list(uploads.glob("*.jpg"))) == 2

    with TestClient(create_app(root=tmp_path)) as http:
        assert http.get("/api/history").json() == {"items": [second, item]}
        assert set(item) == {
            "id",
            "created_at",
            "image_url",
            "conf_used",
            "total_objects",
            "counts",
            "note",
        }
        assert datetime.fromisoformat(item["created_at"]).utcoffset() == timedelta(0)
        path = f"/api/history/{item['id']}"
        record = http.get(path).json()
        expected = {
            key: value for key, value in payload.items() if key != "nutrition_reference"
        }
        assert record == {**expected, **item}
        for scene, size in [(item, (12, 24)), (second, (24, 12))]:
            image = http.get(scene["image_url"])
            assert image.headers["content-type"] == "image/jpeg"
            with Image.open(io.BytesIO(image.content)) as jpeg:
                assert (jpeg.format, jpeg.mode, jpeg.size) == ("JPEG", "RGB", size)
                assert jpeg.getexif().get(274, 1) == 1

        export = "/api/history/export"
        all_json = http.get(export, params={"format": "json"})
        assert all_json.headers["content-type"] == "application/json"
        assert (
            all_json.headers["content-disposition"]
            == 'attachment; filename="fruit_history.json"'
        )
        assert all_json.json() == [
            http.get(f"/api/history/{second['id']}").json(),
            record,
        ]
        ids = f"{item['id']},999"
        assert http.get(export, params={"format": "json", "ids": ids}).json() == [
            record
        ]
        selected = http.get(export, params={"format": "csv", "ids": ids})
        assert selected.headers["content-type"] == "text/csv; charset=utf-8"
        assert (
            selected.headers["content-disposition"]
            == 'attachment; filename="fruit_history.csv"'
        )
        reader = csv.DictReader(io.StringIO(selected.text, newline=""))
        assert reader.fieldnames == [
            "id",
            "created_at",
            "conf_used",
            "total_objects",
            *CLASSES,
            "detections_json",
            "note",
        ]
        (row,) = reader
        assert int(row["id"]) == item["id"]
        assert row["note"] == note
        assert json.loads(row["detections_json"]) == payload["detections"]
        assert {name: int(row[name]) for name in CLASSES} == payload["counts"]
        assert http.get(export, params={"format": "xml"}).status_code == 422
        assert http.get(export).status_code == 422
        assert (
            http.get(export, params={"format": "json", "ids": "1,x"}).status_code == 422
        )
        assert http.delete(path).json() == {"deleted": True, "id": item["id"]}
        assert http.delete(path).status_code == http.get(path).status_code == 404
        assert http.get(item["image_url"]).status_code == 404
        assert len(list(uploads.glob("*.jpg"))) == 1
        assert http.get("/api/history").json() == {"items": [second]}


def test_invalid_history_writes(client, tmp_path):
    upload = photo()
    payload = client.post("/api/predict", files={"file": upload}).json()
    payload["portion_grams"] = dict.fromkeys(CLASSES, 0)
    response = client.post(
        "/api/history",
        files={"file": ("bad.jpg", b"x", "image/jpeg")},
        data={"payload": json.dumps(payload)},
    )
    assert response.status_code == 400
    for invalid in ["{", "{}", json.dumps({**payload, "counts": {}})]:
        assert (
            client.post(
                "/api/history", files={"file": upload}, data={"payload": invalid}
            ).status_code
            == 422
        )
    assert client.get("/api/history").json() == {"items": []}
    assert not list((tmp_path / "data/uploads").iterdir())


@pytest.mark.parametrize("size_source", ["metadata", "graph", "fallback"])
def test_onnx_loaded_once_warmed_twice_and_receives_rgb(tmp_path, monkeypatch, size_source):
    model_path = tmp_path / CONFIG["model"]
    model_path.parent.mkdir(parents=True)
    imgsz = DEFAULT_IMGSZ if size_source == "fallback" else 800
    shape = [1, 3, 800, 800] if size_source == "graph" else [1, 3, "height", "width"]
    model = helper.make_model(helper.make_graph(
        [helper.make_node("Identity", ["images"], ["output"])], "test-input",
        [helper.make_tensor_value_info("images", TensorProto.FLOAT, shape)],
        [helper.make_tensor_value_info("output", TensorProto.FLOAT, shape)],
    ))
    if size_source == "metadata":
        helper.set_model_props(model, {"imgsz": "[800, 800]"})
    save_model(model, model_path)
    loads, calls = [], []
    boxes = SimpleNamespace(
        cls=np.array([2]), conf=np.array([0.91]), xyxy=np.array([[1, 2, 8, 9]])
    )

    class FakeYOLO:
        def __init__(self, path, task):
            loads.append((path, task))

        def predict(self, image, **kwargs):
            calls.append((image.mode, image.size, kwargs))
            return [SimpleNamespace(boxes=boxes)]

    monkeypatch.setitem(sys.modules, "ultralytics", SimpleNamespace(YOLO=FakeYOLO))
    with TestClient(create_app(root=tmp_path)) as http:
        assert len(calls) == 2
        assert http.get("/api/health").json()["mode"] == "onnx"
        for upload in [photo(orientation=6), photo("PNG", mode="RGBA")]:
            result = http.post("/api/predict?conf=0.75", files={"file": upload}).json()
            assert result["counts"] == {"apple": 0, "banana": 0, "pear": 1, "orange": 0}
            assert result["detections"] == [
                {
                    "class_id": 2,
                    "class_name": "pear",
                    "confidence": 0.91,
                    "bbox_xyxy": [1, 2, 8, 9],
                },
            ]
    assert loads == [(str(model_path), "detect")]
    assert [size for _, size, _ in calls] == [
        (imgsz, imgsz),
        (imgsz, imgsz),
        (12, 24),
        (24, 12),
    ]
    assert all(mode == "RGB" for mode, _, _ in calls)
    assert all(
        kwargs["device"] == "cpu" and kwargs["iou"] == CONFIG["iou_threshold"] and kwargs["imgsz"] == imgsz
        for _, _, kwargs in calls
    )
    assert [kwargs["conf"] for _, _, kwargs in calls] == [CONFIG["default_conf"]] * 2 + [0.75, 0.75]


def test_built_frontend_served_after_api(tmp_path):
    dist = tmp_path / "frontend/dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("<title>Fruit</title>", encoding="utf-8")
    with TestClient(create_app(root=tmp_path)) as http:
        assert http.get("/").text == "<title>Fruit</title>"
        assert http.get("/api/health").json()["status"] == "ok"
