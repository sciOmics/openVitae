"""Photos of meals: checked, stripped of what they say beyond the picture, and kept as files.

The app resizes a photo to about 1600 pixels and re-encodes it as a JPEG before sending it, which
already drops its metadata. The server doesn't decode images (no image library, nothing to
exploit); it reads the JPEG's segment structure, refuses what isn't a JPEG of a sensible size,
and drops every metadata segment (EXIF with its location and camera, XMP, comments) before
keeping it, so a photo sent another way can't carry them either.
"""

import os
import tempfile
import uuid
from dataclasses import dataclass
from datetime import date
from pathlib import Path

MAX_PHOTO_BYTES = 3 * 1024 * 1024
MAX_SIDE = 4096
# Start-of-frame markers, which carry the size: baseline, progressive and the rarer kinds.
FRAME_MARKERS = frozenset(
    {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
)
# Metadata: APP1 to APP15 (EXIF, XMP, ICC and makers' own) and comments. APP0 (JFIF) stays.
DROPPED = frozenset({*range(0xE1, 0xF0), 0xFE})


class BadPhoto(ValueError):
    pass


@dataclass(frozen=True)
class Photo:
    data: bytes
    width: int
    height: int


def clean_jpeg(data: bytes) -> Photo:
    """The JPEG without its metadata segments, with its size. Raises BadPhoto for anything
    that isn't a JPEG, or is too big."""
    if len(data) > MAX_PHOTO_BYTES:
        raise BadPhoto(f"A photo can be at most {MAX_PHOTO_BYTES // 2**20} MB")
    if not data.startswith(b"\xff\xd8"):
        raise BadPhoto("Send the photo as a JPEG")
    kept = [b"\xff\xd8"]
    size: tuple[int, int] | None = None
    at = 2
    while at + 4 <= len(data):
        if data[at] != 0xFF:
            raise BadPhoto("That JPEG is damaged")
        marker = data[at + 1]
        if marker == 0xFF:  # fill byte
            at += 1
            continue
        if marker == 0xDA:  # start of scan: the picture itself, to the end
            if size is None:
                break
            kept.append(data[at:])
            width, height = size
            if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE):
                raise BadPhoto(f"A photo can be at most {MAX_SIDE} pixels on a side")
            return Photo(b"".join(kept), width, height)
        length = int.from_bytes(data[at + 2 : at + 4], "big")
        end = at + 2 + length
        if length < 2 or end > len(data):
            raise BadPhoto("That JPEG is damaged")
        if marker in FRAME_MARKERS and length >= 7:
            height = int.from_bytes(data[at + 5 : at + 7], "big")
            width = int.from_bytes(data[at + 7 : at + 9], "big")
            size = (width, height)
        if marker not in DROPPED:
            kept.append(data[at:end])
        at = end
    raise BadPhoto("That JPEG is damaged")


def photo_path(user_id: uuid.UUID, day: date, photo_id: uuid.UUID) -> str:
    return f"photos/{user_id}/{day.year}/{photo_id}.jpg"


def store(files_dir: Path, relative: str, data: bytes) -> None:
    """Write a photo whole or not at all."""
    target = files_dir / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=target.parent, suffix=".part")
    try:
        with os.fdopen(handle, "wb") as out:
            out.write(data)
        os.replace(temporary, target)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def remove(files_dir: Path, relative: str) -> None:
    target = (files_dir / relative).resolve()
    if files_dir.resolve() in target.parents:
        target.unlink(missing_ok=True)
