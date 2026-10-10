"""Time-ordered UUIDs (RFC 9562 version 7)."""

import os
import time
import uuid


def uuid7() -> uuid.UUID:
    """Return a UUIDv7: a 48-bit Unix timestamp in milliseconds followed by random bits.

    IDs sort roughly by creation time, which keeps indexes compact, and clients can generate
    them offline. (Python 3.14 adds ``uuid.uuid7``; this can be replaced when we move to it.)
    """
    timestamp_ms = time.time_ns() // 1_000_000
    value = (timestamp_ms & 0xFFFF_FFFF_FFFF) << 80 | int.from_bytes(os.urandom(10))
    value = (value & ~(0xF << 76)) | (0x7 << 76)  # version 7
    value = (value & ~(0x3 << 62)) | (0x2 << 62)  # RFC 9562 variant
    return uuid.UUID(int=value)
