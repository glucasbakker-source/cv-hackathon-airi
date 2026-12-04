import json
import sqlite3
from contextlib import closing
from pathlib import Path

from PIL import Image


def summary(record: dict) -> dict:
    fields = (
        "id",
        "created_at",
        "image_url",
        "conf_used",
        "total_objects",
        "counts",
        "note",
    )
    return {key: record[key] for key in fields}


def full_record(row: sqlite3.Row) -> dict:
    payload = json.loads(row["payload"])
    return {
        **payload,
        "id": row["id"],
        "created_at": row["created_at"],
        "image_url": f"/api/history/{row['id']}/image",
        "total_objects": sum(payload["counts"].values()),
    }


class History:
    def __init__(self, database: Path, uploads: Path):
        self.database = database
        self.uploads = uploads

    def connect(self):
        connection = sqlite3.connect(self.database, timeout=30)
        connection.row_factory = sqlite3.Row
        return closing(connection)

    def image_path(self, record_id: int) -> Path:
        return self.uploads / f"fruit-scene-{record_id}.jpg"

    def initialize(self) -> None:
        self.database.parent.mkdir(parents=True, exist_ok=True)
        self.uploads.mkdir(parents=True, exist_ok=True)
        with self.connect() as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""
                CREATE TABLE IF NOT EXISTS scenes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                    payload TEXT NOT NULL
                )
            """)
            # A crash between a file operation and a commit may leave an unreferenced JPEG.
            live = {
                self.image_path(row["id"])
                for row in db.execute("SELECT id FROM scenes")
            }
            for path in self.uploads.glob("fruit-scene-*.jpg"):
                if (
                    path.stem.removeprefix("fruit-scene-").isdecimal()
                    and path not in live
                ):
                    path.unlink(missing_ok=True)

    def save(self, payload: dict, image: Image.Image) -> dict:
        with self.connect() as db, db:
            row = db.execute(
                "INSERT INTO scenes(payload) VALUES (?) RETURNING *",
                (json.dumps(payload, ensure_ascii=False, allow_nan=False),),
            ).fetchone()
            path = self.image_path(row["id"])
            try:
                image.save(path, format="JPEG", quality=90)
            except Exception:
                path.unlink(missing_ok=True)
                raise
            return full_record(row)

    def records(self, ids: list[int] | None = None) -> list[dict]:
        query = "SELECT * FROM scenes"
        params = ()
        if ids is not None:
            query += " WHERE id IN (SELECT value FROM json_each(?))"
            params = (json.dumps(ids),)
        with self.connect() as db:
            return [
                full_record(row)
                for row in db.execute(query + " ORDER BY id DESC", params)
            ]

    def get(self, record_id: int) -> dict | None:
        with self.connect() as db:
            row = db.execute(
                "SELECT * FROM scenes WHERE id = ?", (record_id,)
            ).fetchone()
            return full_record(row) if row else None

    def read_image(self, record_id: int) -> bytes | None:
        with self.connect() as db, db:
            # Keep a concurrent DELETE from unlinking an open file on Windows.
            db.execute("BEGIN")
            if db.execute("SELECT 1 FROM scenes WHERE id = ?", (record_id,)).fetchone():
                try:
                    return self.image_path(record_id).read_bytes()
                except FileNotFoundError:
                    pass
        return None

    def delete(self, record_id: int) -> bool:
        with self.connect() as db, db:
            deleted = db.execute(
                "DELETE FROM scenes WHERE id = ?", (record_id,)
            ).rowcount
        if deleted:
            self.image_path(record_id).unlink(missing_ok=True)
        return bool(deleted)
