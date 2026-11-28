import hashlib
import json

import pytest

from prague_pipeline.fetch import common
from prague_pipeline.fetch.common import ChecksumMismatch, NotFound, Remote, ensure
from prague_pipeline.fetch.sheets import Sheet, sheets_for_bbox
from prague_pipeline.fetch.sources import _month_ends_after, ruian_vfr


class FakeWeb:
    def __init__(self, files: dict[str, bytes]):
        self.files = files
        self.calls: list[str] = []

    def __call__(self, url, dest):
        self.calls.append(url)
        if url not in self.files:
            raise NotFound(url)
        dest.write_bytes(self.files[url])


@pytest.fixture(autouse=True)
def tmp_checksums(tmp_path, monkeypatch):
    path = tmp_path / "checksums.json"
    monkeypatch.setattr(common, "CHECKSUMS", path)
    monkeypatch.setattr(common, "RECORD_CHECKSUMS", False)
    return path


def test_download_then_cache_hit(make_ctx):
    ctx = make_ctx()
    web = FakeWeb({"https://x/a.zip": b"hello"})
    p = ensure(ctx, "src", Remote("https://x/a.zip", "a.zip"), transport=web)
    assert p.read_bytes() == b"hello"
    manifest = json.loads((p.parent / "MANIFEST.json").read_text())
    assert manifest["a.zip"]["sha256"] == hashlib.sha256(b"hello").hexdigest()
    ensure(ctx, "src", Remote("https://x/a.zip", "a.zip"), transport=web)
    assert web.calls == ["https://x/a.zip"]  # second call served from cache
    assert ctx.inputs["src/a.zip"] == hashlib.sha256(b"hello").hexdigest()[:16]


def test_fallback_candidate_warns(make_ctx):
    ctx = make_ctx()
    web = FakeWeb({"https://x/latest": b"new"})
    p = ensure(
        ctx, "src", [Remote("https://x/pinned", "p.bin"), Remote("https://x/latest", "l.bin")], transport=web
    )
    assert p.name == "l.bin" and any("unavailable" in w for w in ctx.warnings)
    with pytest.raises(NotFound):
        ensure(ctx, "other", Remote("https://x/none", "n.bin"), transport=web)


def test_checksums_are_recorded_and_enforced(make_ctx, tmp_checksums, monkeypatch):
    ctx = make_ctx()
    monkeypatch.setattr(common, "RECORD_CHECKSUMS", True)
    ensure(ctx, "src", Remote("https://x/a", "a.bin"), transport=FakeWeb({"https://x/a": b"v1"}))
    assert "src/a.bin" in json.loads(tmp_checksums.read_text())
    (ctx.paths.raw("src") / "a.bin").unlink()
    with pytest.raises(ChecksumMismatch):  # the server now serves different bytes
        ensure(ctx, "src", Remote("https://x/a", "a.bin"), transport=FakeWeb({"https://x/a": b"v2"}))


def test_md5_and_size_are_verified(make_ctx):
    ctx = make_ctx()
    good = hashlib.md5(b"data").hexdigest()
    web = FakeWeb(
        {"https://x/f": b"data", "https://x/f.md5": f"{good}  f".encode(), "https://x/bad.md5": b"0" * 32}
    )
    ensure(ctx, "s", Remote("https://x/f", "f", md5_url="https://x/f.md5"), transport=web)
    with pytest.raises(ChecksumMismatch):
        ensure(ctx, "s2", Remote("https://x/f", "f", md5_url="https://x/bad.md5"), transport=web)
    with pytest.raises(ChecksumMismatch):
        ensure(ctx, "s3", Remote("https://x/f", "f", size=99), transport=web)


def test_vfr_candidates_start_with_pinned_month_end():
    import datetime as dt

    assert _month_ends_after("20261031", dt.date(2027, 1, 5)) == ["20261130", "20261231"]
    names = [r.name for r in ruian_vfr(dt.date(2026, 11, 28))]
    assert names == ["20261031_OB_554782_UKSH.xml.zip"]


def test_sheet_selection_and_dmr_code():
    a = Sheet("Prah_6-0", "Praha 6-0", (-745000, -1044000, -742500, -1042000), "id", 1)
    b = Sheet("Prah_6-1", "Praha 6-1", (-742500, -1044000, -740000, -1042000), None, None)
    assert a.dmr_code == "PRAH60"
    assert [s.name for s in sheets_for_bbox((-743000, -1043000, -742000, -1042500), [b, a])] == [
        "Prah_6-0",
        "Prah_6-1",
    ]
    assert sheets_for_bbox((-744000, -1043000, -743000, -1042500), [a, b]) == [a]
