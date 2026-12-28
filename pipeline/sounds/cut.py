"""Cuts the recorded sounds of the game out of the originals, by the recipes in recordings.yaml beside it.

    uv run --no-project --with numpy --with pyyaml python pipeline/sounds/cut.py --raw <folder>
        [--only weir,rain]

The originals stay outside the repository. Writes web/public/audio/*.ogg (Opus),
web/src/audio/recordings.json and the table between the marks in ATTRIBUTION.md. The same
originals and recipes give the same clips.
"""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[2]
RECIPES = Path(__file__).with_name("recordings.yaml")
AUDIO = ROOT / "web/public/audio"
LIST = ROOT / "web/src/audio/recordings.json"
NOTES = ROOT / "ATTRIBUTION.md"
MARKS = ("<!-- recordings:from -->", "<!-- recordings:to -->")
SR = 48000
#: Seconds of the loop's own beginning and end around it: the player loops inside, so what a codec
#: does to the first and last samples of a file is never heard.
PAD = 0.15
PEAK = 0.89


def decode(path: Path, most: float = 3600) -> np.ndarray:
    """Samples of a file, its first `most` seconds, as (2, n)."""
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-t", str(most), "-i", path]
        + ["-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    return np.frombuffer(out, np.float32).reshape(-1, 2).T.astype(np.float64)


def shape(x: np.ndarray, gain) -> np.ndarray:
    """Multiplies the spectrum by gain(Hz); mirrored ends, so that nothing rings at the cuts."""
    n = x.shape[1]
    pad = min(n - 1, SR)
    more = fast(n + 2 * pad) - n - 2 * pad
    y = np.pad(np.pad(x, ((0, 0), (pad, pad)), mode="reflect"), ((0, 0), (0, more)))
    f = np.fft.rfftfreq(y.shape[1], 1 / SR)
    return np.fft.irfft(np.fft.rfft(y) * gain(f), y.shape[1])[:, pad : pad + n]


def band(x: np.ndarray, hp: float, lp: float, slope: float, steep: int = 1) -> np.ndarray:
    """High-pass of order 4 × steep, low-pass of order 2 × slope."""
    return shape(
        x,
        lambda f: (
            1
            / np.sqrt(1 + np.minimum(hp / np.maximum(f, 0.1), 1e3) ** (8 * steep))
            / np.sqrt(1 + (f / lp) ** (4 * slope))
        ),
    )


def a_weight(f: np.ndarray) -> np.ndarray:
    q = f**2
    r = 12194**2 * q**2 / ((q + 20.6**2) * np.sqrt((q + 107.7**2) * (q + 737.9**2)) * (q + 12194**2))
    return r * 1.2589


def loudness(x: np.ndarray, loud: bool) -> float:
    """dB(A) below full scale; of a single sound only its loud part counts."""
    c = np.cumsum((shape(x, a_weight) ** 2).mean(0))
    w = min(4800, x.shape[1] // 4)  # means over a tenth of a second
    p = (c[w:] - c[:-w]) / w
    if loud:
        p = p[p > p.max() * 0.1]
    return 10 * np.log10(p.mean() + 1e-12)


def evenest(x: np.ndarray, length: float, layers: int) -> list[float]:
    """Starts of the passages whose loudness in four bands moves the least; no overlap while there is room."""
    hop = SR // 4
    n = x.shape[1] // hop
    m = x.mean(0)[: n * hop].reshape(n, hop)
    spec = np.abs(np.fft.rfft(m * np.hanning(hop))) ** 2
    f = np.fft.rfftfreq(hop, 1 / SR)
    edges = (80, 300, 1000, 3000, 9000)
    rows = [spec[:, (f >= a) & (f < b)].sum(1) for a, b in zip(edges, edges[1:], strict=False)]
    db = 10 * np.log10(np.array(rows) + 1e-9)
    w = int(length * 4)
    score = np.array([db[:, i : i + w].std(1).mean() for i in range(max(1, n - w))])
    out: list[float] = []
    apart = min(w, max(4, len(score) // layers))
    for _ in range(layers):
        i = int(score.argmin())
        out.append(i / 4)
        score[max(0, i - apart) : i + apart] = np.inf
        if not np.isfinite(score).any():
            break
    return out


def clean(x: np.ndarray, floor_db: float) -> np.ndarray:
    """Takes back by `floor_db` what lies between the tones: the murmur of the place behind a bell."""
    n, hop = 2048, 512
    w = np.hanning(n)
    pad = np.pad(x, ((0, 0), (n, n)))
    count = (pad.shape[1] - n) // hop
    out = np.zeros_like(pad)
    norm = np.zeros(pad.shape[1])
    k = np.ones(3) / 3
    for c in range(x.shape[0]):
        frames = np.array([pad[c, i * hop : i * hop + n] * w for i in range(count)])
        spec = np.fft.rfft(frames, axis=1)
        mag = np.abs(spec)
        # the floor under the tones: what is there in quiet moments, looked at across the neighbouring tones
        quiet = np.percentile(mag[4:-4], 20, axis=0)
        wide = np.pad(quiet, 24, mode="edge")
        floor = np.array([np.median(wide[i : i + 49]) for i in range(len(quiet))])
        over = np.clip((20 * np.log10(mag / (floor + 1e-12) + 1e-9) - 5) / 9, 0, 1)
        over = np.apply_along_axis(lambda v: np.convolve(v, k, "same"), 0, over)
        back = np.fft.irfft(spec * 10 ** (-floor_db * (1 - over) / 20), n, axis=1) * w
        for i in range(count):
            out[c, i * hop : i * hop + n] += back[i]
            if c == 0:
                norm[i * hop : i * hop + n] += w**2
    return (out / np.maximum(norm, 1e-3))[:, n:-n]


def passage(x: np.ndarray, at: float, length: float) -> np.ndarray:
    a, n = int(at * SR), int(length * SR)
    if a + n > x.shape[1]:
        sys.exit(f"passage {at}+{length} s reaches past the end ({x.shape[1] / SR:.1f} s)")
    return x[:, a : a + n].copy()


def fast(n: int) -> int:
    """The next length that is a product of 2, 3 and 5: other lengths make the transform many times slower."""
    while True:
        m = n
        for q in (2, 3, 5):
            while m % q == 0:
                m //= q
        if m == 1:
            return n
        n += 1


def ramp(n: int) -> np.ndarray:
    return np.sin(np.linspace(0, np.pi / 2, n))


def make(x: np.ndarray, c: dict) -> tuple[np.ndarray, list[float]]:
    cross = c.get("cross", 0)
    need = c["len"] + cross
    at = evenest(x, need, c.get("layers", 1)) if c["at"] == "even" else c["at"]
    parts = [passage(x, t, need) for t in at]
    for k, p in enumerate(parts):
        if len(parts) > 1:
            p /= np.sqrt((p**2).mean()) + 1e-9  # each as loud as the others
        if k % 2:
            parts[k] = p[::-1]  # the other way round in the room
    y = sum(parts)
    if "then" in c:
        t, length, over = c["then"]
        z, n = passage(x, t, length), int(over * SR)
        a = np.pad(y, ((0, 0), (0, z.shape[1] - n)))
        a[:, y.shape[1] - n : y.shape[1]] *= ramp(n)[::-1]
        z[:, :n] *= ramp(n)
        a[:, y.shape[1] - n :] += z
        y = a
    y = band(y, c["hp"], c["lp"], c.get("slope", 2), c.get("steep", 1))
    if c["ch"] == 1:
        y = y.mean(0, keepdims=True)
    if "clean" in c:
        y = clean(y, c["clean"])
    if c["kind"] == "loop":
        n, k = int(c["len"] * SR), int(cross * SR)
        # its beginning grows out of what would have come after its end
        head = y[:, :k] * ramp(k) + y[:, n : n + k] * ramp(k)[::-1]
        y = np.concatenate([head, y[:, k:n]], 1)
    else:
        i, o = (int(s * SR) for s in c["fade"])
        y[:, :i] *= ramp(i)
        y[:, -o:] *= ramp(o)[::-1] ** 1.5
    y *= 10 ** ((c["db"] - loudness(y, c["kind"] == "once")) / 20)
    top = np.abs(y).max()
    if top > PEAK:  # round off the few highest peaks instead of making all softer
        knee = PEAK * 0.6
        over = np.abs(y) > knee
        y[over] = np.sign(y[over]) * (
            knee + (PEAK - knee) * np.tanh((np.abs(y[over]) - knee) / (PEAK - knee))
        )
    return y, at


def encode(y: np.ndarray, path: Path, kbps: int) -> None:
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", str(y.shape[0]), "-ar", str(SR), "-i", "-"]
    cmd += ["-c:a", "libopus", "-b:a", f"{kbps}k", "-fflags", "+bitexact", "-flags:a", "+bitexact"]
    cmd += ["-map_metadata", "-1", path]
    subprocess.run(cmd, input=y.T.astype(np.float32).tobytes(), check=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    book = yaml.safe_load(RECIPES.read_text(encoding="utf-8"))
    only = set(filter(None, args.only.split(",")))
    known = json.loads(LIST.read_text(encoding="utf-8"))
    out: dict[str, dict] = {}
    heard: dict[str, np.ndarray] = {}
    for name, c in book["clips"].items():
        s = book["sources"][c["from"]]
        if only and name not in only:
            if name in known:
                out[name] = known[name]
            continue
        if c["from"] not in heard:
            heard[c["from"]] = decode(args.raw / f"{s['file']}.mp3")
        y, at = make(heard[c["from"]], c)
        e = {"file": f"{name}.ogg", "s": round(y.shape[1] / SR, 3)}
        if c["kind"] == "loop":
            p = int(PAD * SR)
            y = np.concatenate([y[:, -p:], y, y[:, :p]], 1)
            e["loop"] = PAD
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d) / e["file"]
            encode(y, tmp, c["kbps"])
            (AUDIO / e["file"]).write_bytes(tmp.read_bytes())
        e |= {k: s[k] for k in ("title", "author", "licence")}
        e["source"] = s.get("original", s["page"])
        out[name] = e
        kb = (AUDIO / e["file"]).stat().st_size / 1024
        print(f"{name:13} {e['s']:6.1f} s {kb:6.0f} KB  peak {np.abs(y).max():.2f}  from {at}")
    LIST.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    credits(book)
    total = sum(f.stat().st_size for f in AUDIO.glob("*.ogg"))
    print(f"all together {total / 2**20:.2f} MB")


def credits(book: dict) -> None:
    rows = [
        "| Clips (`web/public/audio/`) | Title, place | Author | Licence | Source |",
        "|---|---|---|---|---|",
    ]
    for sid, s in book["sources"].items():
        files = ", ".join(f"`{n}.ogg`" for n, c in book["clips"].items() if c["from"] == sid)
        if not files:
            continue
        links = " · ".join(filter(None, [s["page"], s.get("original")]))
        place = f"; {s['place']}" if "place" in s else ""
        rows.append(
            f"| {files} | {s['title'].replace('|', '/')}{place} | {s['author']} | {s['licence']} | {links} |"
        )
    text = NOTES.read_text(encoding="utf-8")
    a, b = text.index(MARKS[0]) + len(MARKS[0]), text.index(MARKS[1])
    NOTES.write_text(text[:a] + "\n" + "\n".join(rows) + "\n" + text[b:], encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
