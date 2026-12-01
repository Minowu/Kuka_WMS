"""Overwrite the FE public floor-plan background image."""

from __future__ import annotations

import os
import time
from pathlib import Path

from fastapi import UploadFile

from app.core.config import resolve_map_background_file_path, settings
from app.modules.warehouse.location_map.location_schema import MapBackgroundUploadResponse

# PNG signature — DEFAULT_BG file is .png; reject mismatched bytes.
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_ALLOWED_CONTENT_TYPES = {"image/png", "image/x-png", "application/octet-stream", ""}


def _atomic_write_png(target: Path, content: bytes) -> None:
    """Write PNG via temp file then replace (avoid partial reads mid-write)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_suffix(target.suffix + ".tmp")
    tmp_path.write_bytes(content)
    tmp_path.replace(target)


async def upload_map_background(upload: UploadFile) -> MapBackgroundUploadResponse:
    filename = (upload.filename or "").lower()
    content_type = (upload.content_type or "").lower().strip()

    if filename and not filename.endswith(".png"):
        raise ValueError("Chỉ chấp nhận ảnh nền định dạng PNG (khớp file public .png)")

    if content_type and content_type not in _ALLOWED_CONTENT_TYPES:
        raise ValueError("Content-Type phải là image/png")

    content = await upload.read()
    if not content:
        raise ValueError("File ảnh trống")

    max_bytes = settings.map_background_max_bytes
    if len(content) > max_bytes:
        raise ValueError(f"File vượt quá giới hạn {max_bytes // (1024 * 1024)}MB")

    if not content.startswith(_PNG_MAGIC):
        raise ValueError("Nội dung không phải file PNG hợp lệ")

    _atomic_write_png(Path(resolve_map_background_file_path()), content)

    mirror = (settings.map_background_mirror_path or "").strip()
    if mirror:
        _atomic_write_png(Path(os.path.abspath(mirror)), content)

    version = str(int(time.time() * 1000))
    public_url = settings.map_background_public_url.rstrip("?")
    return MapBackgroundUploadResponse(
        url=public_url,
        version=version,
        size_bytes=len(content),
    )
