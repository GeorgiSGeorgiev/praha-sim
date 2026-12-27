"""Measures the rendered places (web/tests/e2e/tools/sounds.mjs): loudness, peaks, jumps, brightness, and how
near the balance of low and high tones comes to a recording of such a place. Needs ffmpeg.

uv run --no-project --with numpy --with pyyaml python pipeline/sounds/places.py <dir> [<dir before>]
    [--ref weir=file.wav ...] [--md table.md]
"""

import argparse
import sys
from pathlib import Path

import numpy as np
from cut import SR, a_weight, decode

OCTAVES = [63, 125, 250, 500, 1000, 2000, 4000, 8000]


def spectrum(x: np.ndarray) -> np.ndarray:
    """A-weighted energy in eight octaves, each as dB of the whole."""
    n = 1 << 14
    k = x.shape[1] // n
    parts = x[:, : k * n].reshape(x.shape[0], k, n) * np.hanning(n)
    s = (np.abs(np.fft.rfft(parts, axis=2)) ** 2).mean((0, 1))
    f = np.fft.rfftfreq(n, 1 / SR)
    s = s * a_weight(f) ** 2
    e = np.array([s[(f >= o / 2**0.5) & (f < o * 2**0.5)].sum() for o in OCTAVES])
    return 10 * np.log10(e / max(e.sum(), 1e-20) + 1e-5)


def weighted(x: np.ndarray) -> np.ndarray:
    n = x.shape[1]
    return np.fft.irfft(np.fft.rfft(x, axis=1) * a_weight(np.fft.rfftfreq(n, 1 / SR)), n, axis=1)


def look(path: Path) -> dict:
    x = decode(path)
    y = weighted(x)
    hop = SR // 10
    n = y.shape[1] // hop
    e = (y[:, : n * hop].reshape(y.shape[0], n, hop) ** 2).mean((0, 2)) + 1e-9
    db = 10 * np.log10(e)
    sec = 10 * np.log10(np.convolve(e, np.ones(10) / 10, "valid"))
    # silence at the start (voices fade in) does not count
    side, mid = (y[0] - y[1]) / 2, (y[0] + y[1]) / 2
    return {
        "loud": 10 * np.log10(e[5:].mean()),
        "low": np.quantile(sec[10:], 0.05),
        "high": np.quantile(sec[10:], 0.95),
        "peak": float(np.abs(x).max()),
        "clip": int((np.abs(x) > 0.985).sum()),
        "jump": float(np.abs(np.diff(np.convolve(db[8:], np.ones(3) / 3, "valid"))).max()),
        "wide": 10 * np.log10(((side**2).mean() + 1e-9) / ((mid**2).mean() + 1e-9)),
        "tone": spectrum(x),
    }


def bright(t: np.ndarray) -> float:
    p = 10 ** (t / 10)
    return float(2 ** ((np.log2(OCTAVES) * p).sum() / p.sum()))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("now", type=Path)
    ap.add_argument("was", type=Path, nargs="?")
    ap.add_argument("--ref", nargs="*", default=[])
    ap.add_argument("--md", type=Path)
    args = ap.parse_args()
    refs = {}
    for r in args.ref:
        place, file = r.split("=", 1)
        refs[place] = spectrum(decode(Path(file), 60))
    rows = ["| Place | | Loudness dB(A) | quiet to loud second | Peak | Biggest step in 0.1 s | Middle of the tones | Off the recording |", "|---|---|---|---|---|---|---|---|"]  # fmt: skip # noqa: E501
    bad = []
    for f in sorted(args.now.glob("*.wav")):
        known = args.was is not None and (args.was / f.name).exists()
        for when, d in (("before", args.was), ("now", args.now)):
            if d is None or not (d / f.name).exists():
                continue
            m = look(d / f.name)
            name = f.stem
            silent = m["loud"] < -75
            off = "" if name not in refs or silent else f"{np.abs(np.maximum(m['tone'], -30) - np.maximum(refs[name], -30)).mean():.1f} dB"  # fmt: skip # noqa: E501
            tail = "| silent | | | | | |" if silent else f"| {m['loud']:.1f} | {m['low']:.0f} to {m['high']:.0f} | {m['peak']:.2f} | {m['jump']:.1f} dB | {bright(m['tone']):.0f} Hz | {off} |"  # fmt: skip # noqa: E501
            rows.append(f"| {name if when == 'before' or not known else ''} | {when} {tail}")
            if when == "now" and m["clip"]:
                bad.append(f"{name}: clips")
    print("\n".join(rows))
    if args.md:
        args.md.write_text("\n".join(rows) + "\n", encoding="utf-8")
    print("\n".join(bad))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
