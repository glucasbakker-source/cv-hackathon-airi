"""Shared blocklist guard so banned images can never enter any dataset."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BANNED_FILE = ROOT / "configs" / "banned_images.txt"


def load_banned_tokens(path: Path | None = None) -> tuple[str, ...]:
    target = path or DEFAULT_BANNED_FILE
    if not target.is_file():
        return ()
    tokens: list[str] = []
    for raw in target.read_text(encoding="utf-8").splitlines():
        token = raw.split("#", 1)[0].strip()
        if token:
            tokens.append(token)
    return tuple(tokens)


def matched_banned_token(
    name_or_path: str | Path,
    tokens: Sequence[str] | None = None,
) -> str | None:
    active = load_banned_tokens() if tokens is None else tokens
    name = Path(name_or_path).name.lower()
    for token in active:
        if token.lower() in name:
            return token
    return None


def is_banned_image(
    name_or_path: str | Path,
    tokens: Sequence[str] | None = None,
) -> bool:
    return matched_banned_token(name_or_path, tokens=tokens) is not None
