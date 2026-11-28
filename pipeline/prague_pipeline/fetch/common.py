"""Cached, checksummed downloads into data/raw/<source>/.

- Each source directory has a MANIFEST.json: file -> {url, bytes, sha256, mtime_ns, fetched_at}.
- Immutable files (pinned=True) are verified against the committed checksums.json when an entry exists;
  `pp fetch --record-checksums` adds missing entries. Rolling files are only recorded in the manifest.
- A list of candidates gives dated sources a fallback (pinned version first); using a fallback warns.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from ..context import Context

CHECKSUMS = Path(__file__).with_name("checksums.json")
MANIFEST = "MANIFEST.json"
RECORD_CHECKSUMS = False  # set by `pp fetch --record-checksums`
RETRY_WAITS = (5, 15, 30, 60, 0)  # seconds after each failed attempt (the last attempt does not wait)
_CHUNK = 1 << 20


class NotFound(RuntimeError):
    """The remote file does not exist (HTTP 404/410): try the next candidate."""


class ChecksumMismatch(RuntimeError):
    pass


@dataclass(frozen=True)
class Remote:
    url: str
    name: str  # local file name inside data/raw/<source>/
    pinned: bool = True  # immutable version: verify/record its sha256 in checksums.json
    md5_url: str | None = None  # provider checksum file (e.g. Geofabrik .md5)
    size: int | None = None  # expected size in bytes, if known


Transport = Callable[[str, Path], None]  # download url -> path; raises NotFound


def _requests_transport(url: str, dest: Path) -> None:
    import requests

    last: Exception | None = None
    for wait in RETRY_WAITS:
        try:
            with requests.get(url, stream=True, timeout=(30, 300), allow_redirects=True) as r:
                if r.status_code in (404, 410):
                    raise NotFound(f"{r.status_code} {url}")
                r.raise_for_status()
                with dest.open("wb") as f:
                    for chunk in r.iter_content(_CHUNK):
                        f.write(chunk)
            return
        except NotFound:
            raise
        except Exception as e:  # network or DNS hiccup: retry with growing waits
            last = e
            if wait:
                time.sleep(wait)
    raise RuntimeError(f"download failed after {len(RETRY_WAITS)} attempts: {url}: {last}")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(_CHUNK):
            h.update(chunk)
    return h.hexdigest()


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        while chunk := f.read(_CHUNK):
            h.update(chunk)
    return h.hexdigest()


def load_checksums() -> dict[str, str]:
    return json.loads(CHECKSUMS.read_text(encoding="utf-8")) if CHECKSUMS.exists() else {}


def _save_checksums(data: dict[str, str]) -> None:
    text = json.dumps(dict(sorted(data.items())), indent=2) + "\n"
    CHECKSUMS.write_text(text, encoding="utf-8", newline="\n")


def _load_manifest(d: Path) -> dict:
    p = d / MANIFEST
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def _save_manifest(d: Path, data: dict) -> None:
    text = json.dumps(data, indent=2, sort_keys=True) + "\n"
    (d / MANIFEST).write_text(text, encoding="utf-8", newline="\n")


def _cached_sha(path: Path, entry: dict | None) -> str | None:
    if not path.exists():
        return None
    st = path.stat()
    if entry and entry.get("bytes") == st.st_size and entry.get("mtime_ns") == st.st_mtime_ns:
        return entry["sha256"]
    return sha256_file(path)


def ensure(
    ctx: Context,
    source: str,
    candidates: Remote | Sequence[Remote],
    *,
    transport: Transport | None = None,
) -> Path:
    """Return the local path of the first available candidate, downloading it if needed."""
    cands = [candidates] if isinstance(candidates, Remote) else list(candidates)
    get = transport or _requests_transport
    d = ctx.paths.raw(source)
    manifest = _load_manifest(d)
    checksums = load_checksums()
    # a cached copy of any candidate (pinned first) avoids touching the network
    for i, rem in enumerate(cands):
        path = d / rem.name
        key = f"{source}/{rem.name}"
        sha = _cached_sha(path, manifest.get(rem.name))
        if sha and (not rem.pinned or checksums.get(key, sha) == sha):
            if i > 0:
                ctx.warn(f"{source}: using fallback {rem.name} (pinned {cands[0].name} not cached)")
            return _record(ctx, d, manifest, checksums, source, rem, path, sha)
    for i, rem in enumerate(cands):
        path = d / rem.name
        tmp = path.with_name(path.name + ".part")
        try:
            ctx.log.info("fetch %s -> %s", rem.url, path)
            get(rem.url, tmp)
        except NotFound:
            ctx.log.info("not found: %s", rem.url)
            continue
        size = tmp.stat().st_size
        if rem.size is not None and size != rem.size:
            tmp.unlink()
            raise ChecksumMismatch(f"{rem.url}: {size} bytes, expected {rem.size}")
        if rem.md5_url:
            md5_tmp = tmp.with_name(tmp.name + ".md5")
            get(rem.md5_url, md5_tmp)
            want = md5_tmp.read_text(encoding="ascii").split()[0].lower()
            md5_tmp.unlink()
            if md5_file(tmp) != want:
                tmp.unlink()
                raise ChecksumMismatch(f"{rem.url}: md5 differs from {rem.md5_url}")
        sha = sha256_file(tmp)
        key = f"{source}/{rem.name}"
        if rem.pinned and key in checksums and checksums[key] != sha:
            tmp.unlink()
            raise ChecksumMismatch(f"{rem.url}: sha256 {sha[:12]}… != pinned {checksums[key][:12]}…")
        tmp.replace(path)
        if i > 0:
            ctx.warn(f"{source}: pinned {cands[0].name} unavailable, used {rem.name}")
        manifest.pop(rem.name, None)
        return _record(ctx, d, manifest, checksums, source, rem, path, sha)
    raise NotFound(f"{source}: none of the candidates exist: {[c.url for c in cands]}")


def _record(ctx, d, manifest, checksums, source, rem, path, sha) -> Path:
    st = path.stat()
    entry = manifest.get(rem.name) or {}
    if entry.get("sha256") != sha or entry.get("mtime_ns") != st.st_mtime_ns:
        manifest[rem.name] = {
            "url": rem.url,
            "bytes": st.st_size,
            "sha256": sha,
            "mtime_ns": st.st_mtime_ns,
            "fetched_at": entry.get("fetched_at") or dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        }
        _save_manifest(d, manifest)
    key = f"{source}/{rem.name}"
    if RECORD_CHECKSUMS and rem.pinned and key not in checksums:
        checksums[key] = sha
        _save_checksums(checksums)
    ctx.inputs[key] = sha[:16]
    return path
