"""
Ground height of the city from the 2006 elevation map (Maaiveldhoogte 2006,
m NAP) in source/maaiveldhoogte_2006.png, warped onto Blaeu's map.

    blender/run.sh blender/terrain.py

writes
    public/data/terrain.json         height grid over the map frame (cm NAP)
    public/textures/terrain.jpg      the heights in the legend colours over the map (debug view)

The modern map is matched to Blaeu's with a thin-plate spline through the
control points below (moat corners, the Haven): add or move points and re-run
to improve the fit. Colours are read against the legend swatches; street lines,
water and lettering are dropped and filled from the surrounding colours.
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import imgutil  # noqa: E402
from landmarks import CENTER, FRAME, M_PER_PX  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'source', 'maaiveldhoogte_2006.png')
MAP = os.path.join(ROOT, 'public', 'textures', 'map.jpg')
OUT_JSON = os.path.join(ROOT, 'public', 'data', 'terrain.json')
OUT_TEX = os.path.join(ROOT, 'public', 'textures', 'terrain.jpg')

CELL = 5.0          # grid spacing (m)
BLUR = 8.0          # smoothing (m): slopes instead of terraces between the classes
FADE = 30.0         # outside the city the height eases to BASE over this distance (m)
BASE = -0.7         # m NAP shown at the quay height of the model (lowest class)

# [name, modern map px, Blaeu source px (source/gouda_1650_blaeu.jpg)]
POINTS = [
    ('Kleiwegpoort, north tip', (240, 60), (3765, 1000)),
    ('west corner (Potterspoort)', (52, 238), (2473, 2605)),
    ('north-east corner', (408, 215), (5230, 2000)),
    ('south-east corner at the IJssel', (439, 473), (5600, 3990)),
    ('moat end at the IJssel', (300, 495), (4690, 4400)),
    ('south-west bend of the moat', (100, 420), (2900, 4150)),
    ('Haven junction', (258, 322), (4030, 3185)),
    ('Haven mouth', (352, 500), (4790, 4260)),
]

# legend swatches: (value m NAP, x0, x1, y0, y1) in modern map px
LEGEND = [
    (-0.7, 452, 470, 84, 92),
    (-0.5, 452, 470, 101, 109),
    (-0.3, 452, 470, 119, 127),
    (-0.1, 452, 470, 138, 146),
    (0.25, 452, 470, 157, 165),
    (0.75, 452, 470, 175, 183),
    (1.5, 452, 470, 194, 202),
]
WHITE = 2.5          # "2 tot 3": white, only counted inside the city
MAX_DIST = 0.13      # colour distance (0..1 RGB) still accepted as a legend colour
LEGEND_X = 444       # the legend column: never data


# ------------------------------------------------------------------ helpers
def tps_fit(src, dst):
    """Thin-plate spline src -> dst (both n x 2); returns f(x, y) for arrays."""
    src = np.asarray(src, float)
    dst = np.asarray(dst, float)
    n = len(src)

    def U(d2):
        with np.errstate(divide='ignore', invalid='ignore'):
            return np.where(d2 > 0, 0.5 * d2 * np.log(d2), 0.0)

    d2 = ((src[:, None, :] - src[None, :, :]) ** 2).sum(-1)
    A = np.zeros((n + 3, n + 3))
    A[:n, :n] = U(d2)
    A[:n, n] = A[n, :n] = 1
    A[:n, n + 1:] = src
    A[n + 1:, :n] = src.T
    b = np.zeros((n + 3, 2))
    b[:n] = dst
    w = np.linalg.solve(A, b)

    def f(x, y):
        x = np.asarray(x, float)
        y = np.asarray(y, float)
        out = w[n] + w[n + 1] * x[..., None] + w[n + 2] * y[..., None]
        for i in range(n):
            out = out + U((x - src[i, 0]) ** 2 + (y - src[i, 1]) ** 2)[..., None] * w[i]
        return out[..., 0], out[..., 1]
    return f


def shifts(a, r):
    """All shifts of a 2D array within a (2r+1)^2 window (edge-padded)."""
    p = np.pad(a, r, mode='edge')
    H, W = a.shape
    for dy in range(2 * r + 1):
        for dx in range(2 * r + 1):
            yield p[dy:dy + H, dx:dx + W]


def dilate(mask, r):
    out = np.zeros_like(mask)
    for s in shifts(mask, r):
        out |= s
    return out


def erode(mask, r):
    out = np.ones_like(mask)
    for s in shifts(mask, r):
        out &= s
    return out


def grow(seed, allowed):
    """Flood fill: the part of `allowed` connected to `seed`."""
    region = seed & allowed
    while True:
        nxt = allowed & (region | np.roll(region, 1, 0) | np.roll(region, -1, 0)
                         | np.roll(region, 1, 1) | np.roll(region, -1, 1))
        if (nxt == region).all():
            return region
        region = nxt


def fill(values, valid, steps=200):
    """Fill invalid cells from their valid neighbours, growing outwards.
    Returns the filled values and how many steps each cell was from valid data."""
    v = np.where(valid, values, 0.0)
    ok = valid.copy()
    dist = np.where(valid, 0, -1)
    for step in range(1, steps + 1):
        if ok.all():
            break
        acc = np.zeros_like(v)
        cnt = np.zeros_like(v)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            acc += np.roll(np.roll(v * ok, dy, 0), dx, 1)
            cnt += np.roll(np.roll(ok.astype(float), dy, 0), dx, 1)
        new = ~ok & (cnt > 0)
        v[new] = acc[new] / cnt[new]
        ok |= new
        dist[new] = step
    return v, dist


def blur(a, sigma_cells):
    r = int(np.ceil(3 * sigma_cells))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma_cells) ** 2)
    k /= k.sum()
    p = np.pad(a, r, mode='edge')
    p = np.apply_along_axis(lambda m: np.convolve(m, k, mode='valid'), 1, p)
    return np.apply_along_axis(lambda m: np.convolve(m, k, mode='valid'), 0, p)


def sample(img, u, v):
    """Bilinear sample of a 2D array at float pixel coords (clamped)."""
    H, W = img.shape[:2]
    u = np.clip(u - 0.5, 0, W - 1.001)
    v = np.clip(v - 0.5, 0, H - 1.001)
    i, j = np.floor(v).astype(int), np.floor(u).astype(int)
    fy, fx = v - i, u - j
    return (img[i, j] * (1 - fx) * (1 - fy) + img[i, j + 1] * fx * (1 - fy)
            + img[i + 1, j] * (1 - fx) * fy + img[i + 1, j + 1] * fx * fy)


# ------------------------------------------------------------------ classify the modern map
img = imgutil.load(SRC)                       # H x W x 3, 0..1, top-down
Hm, Wm = img.shape[:2]
swatch = np.array([np.median(img[y0:y1, x0:x1].reshape(-1, 3), axis=0) for _, x0, x1, y0, y1 in LEGEND])
values = np.array([v for v, *_ in LEGEND] + [WHITE])
for (v, *_), c in zip(LEGEND, swatch):
    print('legend %+.2f m  rgb %s' % (v, np.round(c * 255).astype(int)))

refs = np.vstack([swatch, [[1.0, 1.0, 1.0]]])
dist = np.sqrt(((img[:, :, None, :] - refs[None, None]) ** 2).sum(-1))  # H x W x classes
cls = dist.argmin(-1)
near = dist.min(-1) < MAX_DIST
cols = np.arange(Wm)[None, :].repeat(Hm, 0)
near &= cols < LEGEND_X
colored = near & (cls < len(LEGEND))

# the city: coloured ground with its street lines and canals closed over, as
# one piece (seeded at the Markt) with its holes filled
closed = erode(dilate(colored, 6), 6)
seed = np.zeros_like(closed)
seed[250, 250] = True
city = grow(seed, closed)
border = np.zeros_like(city)
border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
city = ~grow(border, ~city)
# white is "2 tot 3" only well inside the city, not the paper round its edge
valid = near & ((cls < len(LEGEND)) | erode(city, 3))

# majority vote in a 5x5 window among the accepted pixels
counts = np.zeros((Hm, Wm, len(refs)))
for k in range(len(refs)):
    onehot = (valid & (cls == k)).astype(float)
    counts[:, :, k] = sum(shifts(onehot, 2))
total = counts.sum(-1)
major = counts.argmax(-1)
known = city & (total >= 3)
height_m, _ = fill(values[major], known)          # NAP metres, filled across lines/water
print('city pixels', int(city.sum()), 'classified', int(known.sum()))

# ------------------------------------------------------------------ warp onto the world grid
x0 = (FRAME[0] - CENTER[0]) * M_PER_PX
z0 = (FRAME[1] - CENTER[1]) * M_PER_PX
x1 = (FRAME[2] - CENTER[0]) * M_PER_PX
z1 = (FRAME[3] - CENTER[1]) * M_PER_PX
nx = int(np.ceil((x1 - x0) / CELL)) + 1
nz = int(np.ceil((z1 - z0) / CELL)) + 1
gx, gz = np.meshgrid(x0 + np.arange(nx) * CELL, z0 + np.arange(nz) * CELL)
f = tps_fit([b for _, _, b in POINTS], [m for _, m, _ in POINTS])
u, v = f(gx / M_PER_PX + CENTER[0], gz / M_PER_PX + CENTER[1])
inside_img = (u >= 0) & (v >= 0) & (u < Wm) & (v < Hm)
ui = np.clip(u.astype(int), 0, Wm - 1)
vi = np.clip(v.astype(int), 0, Hm - 1)
inside = inside_img & city[vi, ui]
h = np.where(inside, sample(height_m, u, v), BASE)

# outside the city: carry the edge heights out, easing to BASE
h, steps = fill(h, inside)
w = np.clip(1 - steps * CELL / FADE, 0, 1)
h = BASE + (h - BASE) * np.where(inside, 1.0, w)
h = blur(h, BLUR / CELL)
h = np.maximum(h, BASE)
print('grid %d x %d, %.2f .. %.2f m NAP' % (nx, nz, h.min(), h.max()))

with open(OUT_JSON, 'w') as fh:
    json.dump({
        'source': 'Maaiveldhoogte 2006 (m NAP), warped onto Blaeu ca. 1650 by blender/terrain.py',
        'x0': round(x0, 2), 'z0': round(z0, 2), 'cell': CELL, 'nx': nx, 'nz': nz,
        'base': BASE,
        'units': 'cm NAP, row-major from (x0, z0), +x first',
        'heights': [int(round(c * 100)) for c in h.ravel()],
    }, fh, separators=(',', ':'))
print('wrote', os.path.relpath(OUT_JSON, ROOT))

# ------------------------------------------------------------------ debug texture: legend colours over the map
base_img = imgutil.downsample(imgutil.load(MAP), 2)
TH, TW = base_img.shape[:2]
ty, tx = np.mgrid[0:TH, 0:TW]
wx = x0 + (tx + 0.5) / TW * (x1 - x0)
wz = z0 + (ty + 0.5) / TH * (z1 - z0)
hh = sample(h, (wx - x0) / CELL + 0.5, (wz - z0) / CELL + 0.5)
ramp_v = values
ramp_c = refs.copy()
ramp_c[-1] = [0.97, 0.93, 0.95]
col = np.stack([np.interp(hh, ramp_v, ramp_c[:, c]) for c in range(3)], -1)
contour = (np.abs(((hh + 10.125) / 0.25) % 1 - 0.5) > 0.47)[..., None]   # every 25 cm, between the classes
out = base_img * 0.45 + col * 0.55
out = np.where(contour, out * 0.55, out)
imgutil.save(out, OUT_TEX, 'JPEG', 85)
print('wrote', os.path.relpath(OUT_TEX, ROOT))
