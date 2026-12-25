#!/usr/bin/env python3
"""Cut the round-badge avatar from avatar/avatar.png -> assets/site/avatar.png.

The source is the full character on a white background. This finds the drawing's bounds
(ignoring the soft grey shadow), centres the square crop on them and sizes it so the whole
figure sits inside a circle - nothing is chopped, nothing is off-centre.
The tinted disc (the white paper multiplied into a soft blue-grey gradient) and the circular edge
are baked into the PNG, so the page needs no blend modes or masks at runtime (cheap in Safari).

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
S = 360
art = np.asarray(canvas.resize((S, S), Image.LANCZOS)).astype(float) / 255.0

# disc tint = CSS: radial-gradient(circle at 50% 32%, #f4f8fd 0%, #dbe6f4 62%, #bccbe3 100%)
yy, xx = np.mgrid[0:S, 0:S]
far = np.hypot(S * 0.5, S * 0.68)                       # farthest corner from (50%, 32%)
t = np.hypot(xx + 0.5 - S * 0.5, yy + 0.5 - S * 0.32) / far
stops = [(0.0, (0xf4, 0xf8, 0xfd)), (0.62, (0xdb, 0xe6, 0xf4)), (1.0, (0xbc, 0xcb, 0xe3))]
tint = np.zeros((S, S, 3))
for c in range(3):
    tint[:, :, c] = np.interp(t, [p for p, _ in stops], [col[c] for _, col in stops])
rgb = art * (tint / 255.0)                               # multiply: white paper -> tint, line art stays

# circular alpha, anti-aliased (4x supersampled edge)
ss = 4
big = np.hypot(np.mgrid[0:S * ss, 0:S * ss][1] + 0.5 - S * ss / 2, np.mgrid[0:S * ss, 0:S * ss][0] + 0.5 - S * ss / 2) <= S * ss / 2
alpha = big.reshape(S, ss, S, ss).mean(axis=(1, 3))
rgba = np.dstack([rgb, alpha])
out = ROOT / 'assets/site/avatar.png'
out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray((rgba * 255).round().astype('uint8'), 'RGBA').save(out, optimize=True)
print(f'wrote {out.relative_to(ROOT)}')
