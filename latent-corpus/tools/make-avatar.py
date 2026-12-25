#!/usr/bin/env python3
"""Cut the round-badge avatar from avatar/avatar.png -> assets/site/avatar.png.

The source is the full character on a white background. This finds the drawing's bounds
(ignoring the soft grey shadow), centres the square crop on them and sizes it so the whole
figure sits inside a circle - nothing is chopped, nothing is off-centre.

    python3 tools/make-avatar.py        (needs Pillow + numpy)
"""
from pathlib import Path
from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
im = Image.open(ROOT / 'avatar/avatar.png').convert('RGB')
a = np.array(im).astype(int)
luma = (a[:, :, 0] * 299 + a[:, :, 1] * 587 + a[:, :, 2] * 114) // 1000
sat = a.max(axis=2) - a.min(axis=2)
ys, xs = np.where((luma < 200) | (sat > 60))          # drawing pixels; the drop shadow is lighter
cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
R = np.percentile(np.hypot(xs - cx, ys - cy), 99.7)  # radius that holds the figure (ignores strays)
side = int(2 * R * 1.03)
box = (int(cx - side / 2), int(cy - side / 2), int(cx + side / 2), int(cy + side / 2))
canvas = Image.new('RGB', (side, side), (255, 255, 255))
crop = im.crop((max(0, box[0]), max(0, box[1]), min(im.width, box[2]), min(im.height, box[3])))
canvas.paste(crop, (max(0, -box[0]), max(0, -box[1])))
out = ROOT / 'assets/site/avatar.png'
out.parent.mkdir(parents=True, exist_ok=True)
canvas.resize((360, 360), Image.LANCZOS).save(out, optimize=True)
print(f'wrote {out.relative_to(ROOT)}')
