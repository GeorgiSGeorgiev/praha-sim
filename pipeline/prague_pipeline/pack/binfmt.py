"""Binary container for runtime files (docs/schemas.md, "Binary container"): writer and reader.

Layout (little-endian): header `magic u32 'PRGS', version u16, kind u16, sectionCount u16,
reserved u16`, then the section table (`id u16, offset u32, length u32` per section), then the
sections, each starting at a 4-byte aligned offset. A section is a list of typed arrays:
`arrayCount u32`, then per array `dtype u8, flags u8, stride u8, reserved u8, count u32` and the
data padded to 4 bytes. flags bit0 = delta-coded: element i stores (v[i] - v[i - stride]) mod 2^bits,
so the decoder takes a running sum per component. Files are gzip-compressed with mtime 0.
"""

from __future__ import annotations

import gzip
import struct
from dataclasses import dataclass

import numpy as np

MAGIC = b"PRGS"
VERSION = 1
KIND_TILE = 1
KIND_NETWORK = 2
KIND_TRANSIT = 3
KIND_MACRO = 4
KIND_PEDS = 5
KIND_FIRE = 6
KIND_FLOOD = 7

DTYPES: dict[int, np.dtype] = {
    1: np.dtype("<u1"),
    2: np.dtype("<u2"),
    3: np.dtype("<u4"),
    4: np.dtype("<i2"),
    5: np.dtype("<i4"),
    6: np.dtype("<f4"),
}
CODE = {v: k for k, v in DTYPES.items()}
FLAG_DELTA = 1


@dataclass
class Arr:
    """One typed array of a section. `delta` > 0 delta-codes it with that stride (unsigned only)."""

    data: np.ndarray
    delta: int = 0


def _pad4(n: int) -> int:
    return (4 - n % 4) % 4


def _unsigned(dt: np.dtype) -> np.dtype:
    return np.dtype(f"<u{dt.itemsize}")


def delta_encode(a: np.ndarray, stride: int) -> np.ndarray:
    """Signed ints are coded on their two's-complement bits (same width, same dtype back)."""
    if a.dtype.kind not in "ui":
        raise ValueError("delta coding needs an integer dtype")
    u = a.view(_unsigned(a.dtype)) if a.dtype.kind == "i" else a
    out = u.copy()
    if len(u) > stride:
        # unsigned subtraction wraps modulo 2^bits, which is exactly the coding
        out[stride:] = u[stride:] - u[:-stride]
    return out.view(a.dtype) if a.dtype.kind == "i" else out


def delta_decode(a: np.ndarray, stride: int) -> np.ndarray:
    if len(a) % stride:
        raise ValueError("array length is not a multiple of the delta stride")
    u = a.view(_unsigned(a.dtype)) if a.dtype.kind == "i" else a
    comp = u.reshape(-1, stride).astype(np.uint64).cumsum(axis=0)
    out = (comp % (1 << (8 * a.dtype.itemsize))).astype(u.dtype).reshape(-1)
    return out.view(a.dtype) if a.dtype.kind == "i" else out


def encode_section(arrays: list[Arr | np.ndarray]) -> bytes:
    parts = [struct.pack("<I", len(arrays))]
    for item in arrays:
        arr = item if isinstance(item, Arr) else Arr(item)
        data = np.ascontiguousarray(arr.data)
        if data.ndim != 1:
            data = data.reshape(-1)
        if data.dtype.newbyteorder("<") not in CODE:
            raise TypeError(f"unsupported dtype {data.dtype}")
        data = data.astype(data.dtype.newbyteorder("<"), copy=False)
        flags, stride = (FLAG_DELTA, arr.delta) if arr.delta else (0, 0)
        if arr.delta:
            data = delta_encode(data, arr.delta)
        raw = data.tobytes()
        parts.append(struct.pack("<BBBBI", CODE[data.dtype], flags, stride, 0, len(data)))
        parts.append(raw + b"\0" * _pad4(len(raw)))
    return b"".join(parts)


def decode_section(buf: bytes | memoryview) -> list[np.ndarray]:
    buf = memoryview(buf)
    (n,) = struct.unpack_from("<I", buf, 0)
    pos, out = 4, []
    for _ in range(n):
        code, flags, stride, _, count = struct.unpack_from("<BBBBI", buf, pos)
        pos += 8
        dt = DTYPES[code]
        a = np.frombuffer(buf, dtype=dt, count=count, offset=pos).copy()
        pos += count * dt.itemsize
        pos += _pad4(count * dt.itemsize)
        out.append(delta_decode(a, stride) if flags & FLAG_DELTA else a)
    return out


def encode_container(sections: dict[int, list[Arr | np.ndarray]], kind: int = KIND_TILE) -> bytes:
    ids = sorted(sections)
    header = struct.pack("<4sHHHH", MAGIC, VERSION, kind, len(ids), 0)
    table_len = 10 * len(ids)
    offset = len(header) + table_len
    offset += _pad4(offset)
    table, body = [], []
    for sid in ids:
        data = encode_section(sections[sid])
        table.append(struct.pack("<HII", sid, offset, len(data)))
        body.append(data)
        offset += len(data)  # sections are multiples of 4 bytes, so the next offset stays aligned
    head = header + b"".join(table)
    return head + b"\0" * _pad4(len(head)) + b"".join(body)


def decode_container(blob: bytes) -> tuple[int, dict[int, list[np.ndarray]]]:
    if blob[:2] == b"\x1f\x8b":
        blob = gzip.decompress(blob)
    magic, version, kind, count, _ = struct.unpack_from("<4sHHHH", blob, 0)
    if magic != MAGIC or version != VERSION:
        raise ValueError(f"not a PRGS v{VERSION} file: {magic!r} v{version}")
    out = {}
    for i in range(count):
        sid, off, length = struct.unpack_from("<HII", blob, 12 + 10 * i)
        if off % 4:
            raise ValueError(f"section {sid} is not 4-byte aligned")
        out[sid] = decode_section(memoryview(blob)[off : off + length])
    return kind, out


def gzip_bytes(raw: bytes) -> bytes:
    """Deterministic gzip (no timestamp, no file name)."""
    return gzip.compress(raw, compresslevel=9, mtime=0)
