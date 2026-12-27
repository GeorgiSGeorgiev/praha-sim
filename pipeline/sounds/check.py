"""Checks the finished clips (needs ffmpeg): seams, loudness, peaks, and whether words could be made out.

uv run --no-project --with numpy --with pyyaml python pipeline/sounds/check.py [--raw <folder>]
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import yaml
from cut import AUDIO, LIST, RECIPES, SR, band, decode, loudness

#: Clips with people in them: what tells speech (loudness that swings 2–8 times a second) must be mostly gone.
VOICES = ("market", "crowd", "beergarden", "traminside", "city")


def swing(x: np.ndarray) -> float:
    """How deep the loudness of the speech band swings at the rate of syllables (share of the mean)."""
    y = band(x, 400, 3000, 2).mean(0)
    hop = SR // 100
    n = len(y) // hop
    e = np.sqrt((y[: n * hop].reshape(n, hop) ** 2).mean(1))
    s = np.abs(np.fft.rfft((e - e.mean()) * np.hanning(n))) / (e.sum() / 2)
    f = np.fft.rfftfreq(n, 0.01)
    return float(np.sqrt((s[(f >= 2) & (f <= 8)] ** 2).sum()))


def levels(x: np.ndarray, hop: int) -> np.ndarray:
    n = x.shape[1] // hop
    return 10 * np.log10((x[:, : n * hop].reshape(x.shape[0], n, hop) ** 2).mean((0, 2)) + 1e-12)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path)
    args = ap.parse_args()
    book = yaml.safe_load(RECIPES.read_text(encoding="utf-8"))
    bad = []
    for name, e in json.loads(LIST.read_text(encoding="utf-8")).items():
        x = decode(AUDIO / e["file"])
        c = book["clips"][name]
        line = f"{name:13} {loudness(x, c['kind'] == 'once'):6.1f} dB(A)  peak {np.abs(x).max():.2f}"
        if np.abs(x).max() > 0.99:
            bad.append(f"{name}: too loud")
        if "loop" in e:
            a = int(e["loop"] * SR)
            n = round(e["s"] * SR)
            y = np.concatenate([x[:, a : a + n]] * 2, 1)
            # the seam against everything else: the step between samples, and the loudness of 50 ms
            d = np.abs(np.diff(y)).max(0)
            step = d[n - 2 : n + 2].max() / np.quantile(d, 0.9999)
            lv = levels(y, SR // 20)
            jumps = np.abs(np.diff(lv))
            k = len(lv) // 2
            seam = jumps[k - 3 : k + 3].max() / np.quantile(jumps, 0.99)
            sec = levels(x[:, a : a + n], SR)
            line += f"  seam step {step:.2f}, level {seam:.2f} of the usual"
            line += f"; seconds {sec.min():.1f} to {sec.max():.1f} dB"
            if step > 1.2 or seam > 1.6:
                bad.append(f"{name}: the seam shows")
        if name in VOICES:
            line += f"  syllables {swing(x):.3f}"
            if args.raw:
                raw = decode(args.raw / f"{book['sources'][c['from']]['file']}.mp3")
                w = 20 * SR
                was = [swing(raw[:, i : i + w]) for i in range(0, raw.shape[1] - w + 1, w)][:12]
                line += f" (original {min(was):.3f} to {max(was):.3f})"
        print(line)
    if bad:
        sys.exit("\n".join(bad))


if __name__ == "__main__":
    main()
