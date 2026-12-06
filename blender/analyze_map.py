"""
Analyse the Blaeu map of Gouda (ca. 1650) and write the layout data used by the
Three.js scene.  Runs inside Blender's bundled Python (needs only numpy):

    blender/run.sh blender/analyze_map.py source/gouda_1650_blaeu.jpg public

Outputs (in <outdir>):
    data/layout.json     houses, trees, wall contour, landmarks, world transform
    textures/map.jpg     map cropped to the engraved frame (ground texture)
    textures/water.png   water mask (white = water) for the water plane
    textures/debug.jpg   classification overlay, for checking the analysis

All positions in layout.json are in world metres: x = east-ish, z = south-ish
(the map's own orientation, north is roughly up but not exactly).
"""
import sys, os, json, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import imgutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landmarks import LANDMARKS, EXCLUDE_RECTS, NOT_WATER_RECTS, FRAME, CENTER, M_PER_PX, MOAT_POLY, LAND_HEIGHT, CLEARANCE
import houses as houselib
import bridges as bridgelib
import land as landmesh
import canals

args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
random.seed(1650)

F = 8                                    # analysis cell = 8x8 source px (~2.8 m)
img = imgutil.load(SRC)
d = imgutil.downsample(img, F)
H2, W2 = d.shape[:2]
r, g, b = d[..., 0], d[..., 1], d[..., 2]


def box(x, k):
    """Mean filter with radius k (cells)."""
    p = np.pad(x.astype(np.float64), k, mode='edge')
    c = np.pad(np.cumsum(np.cumsum(p, 0), 1), ((1, 0), (1, 0)))
    n = 2 * k + 1
    return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)


def rect_mask(rects):
    m = np.zeros((H2, W2), bool)
    for x0, y0, x1, y1 in rects:
        m[y0 // F:y1 // F + 1, x0 // F:x1 // F + 1] = True
    return m


# ---------------------------------------------------------------- classes
fx0, fy0, fx1, fy1 = FRAME
inside_frame = np.zeros((H2, W2), bool)
inside_frame[fy0 // F + 4:fy1 // F - 4, fx0 // F + 4:fx1 // F - 4] = True
valid = inside_frame & ~rect_mask(EXCLUDE_RECTS)

roof = (r - g > 0.22) & (r > 0.45) & valid
green = (g > r) & (g > b + 0.02) & ~roof & valid
br = box(b / np.maximum(r, 1e-3), 2)
sat = box((d.max(-1) - d.min(-1)) / np.maximum(d.max(-1), 1e-3), 2)
water = (br > 0.76) & (sat < 0.3) & ~roof & valid & ~rect_mask(NOT_WATER_RECTS)
# clean-up: majority filter, then keep only large connected bodies of water
water = box(water, 2) > 0.5


def components(mask):
    """4-connected component labelling (pure python BFS, fine at this size)."""
    lab = np.zeros(mask.shape, np.int32)
    sizes = [0]
    H, W = mask.shape
    flat = mask.ravel()
    lf = lab.ravel()
    n = 0
    for start in np.flatnonzero(flat):
        if lf[start]:
            continue
        n += 1
        stack = [start]
        lf[start] = n
        cnt = 0
        while stack:
            i = stack.pop()
            cnt += 1
            y, x = divmod(i, W)
            for j in (i - 1 if x > 0 else -1, i + 1 if x < W - 1 else -1,
                      i - W if y > 0 else -1, i + W if y < H - 1 else -1):
                if j >= 0 and flat[j] and not lf[j]:
                    lf[j] = n
                    stack.append(j)
        sizes.append(cnt)
    return lab, np.array(sizes)


lab, sizes = components(water)
keep = np.flatnonzero(sizes >= 400)
keep = keep[keep > 0]
water = np.isin(lab, keep)

# Straighten the canals (they were dug, not grown); rivers keep their shape.
K = 2                                    # clean water mask is K x finer
water_raw = water
water_fine, canal_segs, river = canals.straighten(water_raw, k=K)
# Bridges: street crossings found as dry gaps in the traced canals. Where a gap
# split a canal, a connecting run lets the water pass under the bridge.
bridge_cells, connectors = bridgelib.detect(canal_segs, water_raw, roof)
canals.paint(water_fine, connectors, K)
canal_segs = canal_segs + connectors
water = imgutil.downsample(water_fine[..., None].astype(np.float32), K)[..., 0] > 0.5
print('canal segments=%d (+%d under bridges), bridges=%d' % (len(canal_segs), len(connectors), len(bridge_cells)))

# ---------------------------------------------------------- city outline
# Close the bridges by dilating the water, flood from the town centre over
# land, then fill the holes (inner canals) => everything within the singels.
def poly_mask(poly):
    yy, xx = np.mgrid[0:H2, 0:W2]
    px, py = (xx + 0.5) * F, (yy + 0.5) * F
    inside = np.zeros((H2, W2), bool)
    n = len(poly)
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        cond = (y1 > py) != (y2 > py)
        xi = (x2 - x1) * (py - y1) / ((y2 - y1) or 1e-9) + x1
        inside ^= cond & (px < xi)
    return inside


moat_poly = poly_mask(MOAT_POLY)
# Town = land inside the moat polygon, with the inner canals closed over
# (morphological closing) so the outline follows the moat's inner bank.
land = ~water & valid & moat_poly
lab2, sz2 = components(land)
big = np.flatnonzero(sz2 >= 200)
land = np.isin(lab2, big[big > 0])
KC = 9                                   # closing radius in cells (~25 m)
closed = box(box(land, KC) > 0.01, KC) > 0.99
city = (closed | land) & moat_poly
# keep only the main blob
lab3, sz3 = components(city)
sz3[0] = 0
city = lab3 == int(np.argmax(sz3))


def trace_contour(mask):
    """Moore-neighbour boundary trace of the largest blob -> list of (x, y) cells."""
    ys, xs = np.nonzero(mask)
    i = np.argmin(xs * 100000 + ys)
    start = (xs[i], ys[i])
    nb = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]
    pts = [start]
    cur, back = start, 0
    for _ in range(200000):
        found = False
        for k in range(8):
            dd = (back + k) % 8
            nx, ny = cur[0] + nb[dd][0], cur[1] + nb[dd][1]
            if 0 <= nx < mask.shape[1] and 0 <= ny < mask.shape[0] and mask[ny, nx]:
                back = (dd + 5) % 8
                cur = (nx, ny)
                found = True
                break
        if not found or cur == start:
            break
        pts.append(cur)
    return pts


def simplify(pts, eps):
    """Douglas-Peucker on a closed polyline."""
    def dp(p):
        if len(p) < 3:
            return p
        a, bb = np.array(p[0], float), np.array(p[-1], float)
        ab = bb - a
        L = np.hypot(*ab) or 1.0
        dists = [abs(np.cross(ab, np.array(q, float) - a)) / L for q in p[1:-1]]
        i = int(np.argmax(dists)) + 1
        if dists[i - 1] > eps:
            return dp(p[:i + 1])[:-1] + dp(p[i:])
        return [p[0], p[-1]]
    half = len(pts) // 2
    return dp(pts[:half + 1])[:-1] + dp(pts[half:] + [pts[0]])[:-1]


contour = simplify(trace_contour(city), 2.5)


# ------------------------------------------------------------- transforms
def to_world(px, py):
    return (round((px - CENTER[0]) * M_PER_PX, 2), round((py - CENTER[1]) * M_PER_PX, 2))


def cell_world(cxl, cyl):
    return to_world(cxl * F + F / 2, cyl * F + F / 2)


# ------------------------------------------------------------------ houses
# 1. rows along the canal quays, gables (windows) facing the water
# 2. infill of the remaining built-up areas, facing outward to open space
# Every footprint is collision-checked: no overlaps with houses, the city wall
# and its towers, or landmark clearance zones.
roof_dens = box(roof, 4)                 # roof density from the map, ~11 m radius


def world_px(x, z):
    return x / M_PER_PX + CENTER[0], z / M_PER_PX + CENTER[1]


def is_water(x, z):
    px, py = world_px(x, z)
    i, j = int(py / F * K), int(px / F * K)
    if not (0 <= i < water_fine.shape[0] and 0 <= j < water_fine.shape[1]):
        return True
    return bool(water_fine[i, j])


roof_wide = box(roof, 7)                 # ~20 m radius


def built_up(x, z):
    """Roof density from the map. Inside the walls the quays were built up almost
    everywhere (Blaeu's oblique view often hides them), so any roofs nearby count."""
    px, py = world_px(x, z)
    i, j = int(py // F), int(px // F)
    if not (0 <= i < H2 and 0 <= j < W2):
        return 0.0
    if city[i, j] and roof_wide[i, j] > 0.06:
        return 1.0
    return float(roof_dens[i, j])


def inside(x, z):
    px, py = world_px(x, z)
    i, j = int(py // F), int(px // F)
    return 0 <= i < H2 and 0 <= j < W2 and bool(valid[i, j])


fp = houselib.Footprints()
wall_w = [cell_world(x, y) for (x, y) in contour]
for i, (ax, az) in enumerate(wall_w):                 # wall segments + possible tower spots
    bx, bz = wall_w[(i + 1) % len(wall_w)]
    L = math.hypot(bx - ax, bz - az)
    fp.add(fp.make((ax + bx) / 2, (az + bz) / 2, math.atan2(bz - az, bx - ax), L / 2 + 1.0, 2.5))
    fp.add(fp.make(ax, az, 0.0, 5.0, 5.0))
for lm in LANDMARKS:
    if lm['asset'] in CLEARANCE:
        hx, hz = CLEARANCE[lm['asset']]
        x, z = to_world(*lm['px'])
        fp.add(fp.make(x, z, math.radians(lm['rot']), hx, hz))


def dist_to_wall(x, z):
    best = 1e9
    for i, (ax, az) in enumerate(wall_w):
        bx, bz = wall_w[(i + 1) % len(wall_w)]
        dx, dz = bx - ax, bz - az
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / ((dx * dx + dz * dz) or 1)))
        best = min(best, math.hypot(x - ax - t * dx, z - az - t * dz))
    return best


canals_w = [(*to_world(a[0] * F, a[1] * F), *to_world(b[0] * F, b[1] * F), 2 * h * F * M_PER_PX)
            for (a, b, h) in canal_segs]
# ------------------------------------------------------------------ bridges
bridges = []
for (bx_, by_, ang, half, gap) in bridge_cells:
    x, z = to_world(bx_ * F, by_ * F)
    span = 2 * half * F * M_PER_PX
    width = min(10.0, max(6.0, gap * F * M_PER_PX))
    bridges.append({
        'pos': [round(x, 2), round(z, 2)],
        'canalAngle': round(ang, 4),          # canal direction in the x-z plane (radians)
        'span': round(span, 2),               # canal width to cross (m)
        'width': round(width, 2),             # deck width = street width (m)
    })
    # keep the street landings open: no houses or trees on the bridge or in the
    # street running away from it on both quays
    fp.add(fp.make(x, z, ang + math.pi / 2, span / 2 + houselib.QUAY + 18.0, width / 2 + 0.5))

placer = houselib.Placer(fp, is_water, built_up, inside, min_built=0.18, rng=random.Random(1650))
# a quay whose bank is the city wall (the singel's inner side) gets no row
placer.canal_rows(canals_w, skip_side=lambda x, z: dist_to_wall(x, z) < 12.0)
n_rows = len(placer.houses)

# infill candidates: map cells with roofs, ridge across the local row direction,
# gable towards falling roof density (the street side)
rm = box(roof, 1)
gy_, gx_ = np.gradient(rm)
Jxx, Jyy, Jxy = box(gx_ * gx_, 5), box(gy_ * gy_, 5), box(gx_ * gy_, 5)
theta = 0.5 * np.arctan2(2 * Jxy, Jxx - Jyy)       # axis across the house rows
dgy, dgx = np.gradient(box(roof, 3))
S = 3                                               # candidate every 3 cells (~8.4 m)
roof_frac = imgutil.downsample(roof[..., None].astype(np.float32), S)[..., 0]
water_frac = imgutil.downsample(water[..., None].astype(np.float32), S)[..., 0]
cands = []
for hy in range(roof_frac.shape[0]):
    for hx in range(roof_frac.shape[1]):
        if roof_frac[hy, hx] < 0.42 or water_frac[hy, hx] > 0.2:
            continue
        cxl, cyl = hx * S + S // 2, hy * S + S // 2
        t = float(theta[cyl, cxl])
        ux, uz = math.cos(t), math.sin(t)
        if ux * -dgx[cyl, cxl] + uz * -dgy[cyl, cxl] < 0:  # point the gable outward
            ux, uz = -ux, -uz
        wx, wz = cell_world(cxl, cyl)
        cands.append((wx, wz, math.atan2(uz, ux), float(roof_frac[hy, hx])))
placer.infill(cands)
houses = placer.houses
print('houses canal-rows=%d infill=%d rejects=%s' % (n_rows, len(houses) - n_rows, placer.rejects))

# ------------------------------------------------------------------ trees
# gardens; never inside a house, the wall or a landmark
trees = []
gf = imgutil.downsample(green[..., None].astype(np.float32), S)[..., 0]
for hy in range(gf.shape[0]):
    for hx in range(gf.shape[1]):
        if gf[hy, hx] > 0.35 and water_frac[hy, hx] < 0.1 and random.random() < 0.22:
            wx, wz = cell_world(hx * S + 1 + random.random(), hy * S + 1 + random.random())
            s_ = random.uniform(0.7, 1.3)
            if not is_water(wx, wz) and fp.try_add(fp.make(wx, wz, 0.0, 2.4 * s_, 2.4 * s_)):
                trees.append([wx, wz, round(s_, 2)])

# house debug image: canal rows green, infill orange, rejected row slots as dots
# (red = collision, blue = water, grey = no roofs on the map), at K x resolution
hd = np.repeat(np.repeat(d * 0.5 + 0.5, K, 0), K, 1)
hd[water_fine] = [0.55, 0.7, 0.95]
cpx = F / K                                           # source px per debug pixel


def to_dbg(x, z):
    px, py = world_px(x, z)
    return px / cpx, py / cpx


for rec in houses:
    x, z, rot, variant, hs, sx, sz, src = rec
    dep, wid = houselib.footprint(variant, sx, sz)
    phi = -rot
    cxp, cyp = to_dbg(x, z)
    hxp, hzp = dep / 2 / M_PER_PX / cpx, wid / 2 / M_PER_PX / cpx
    rr = int(math.hypot(hxp, hzp)) + 2
    y0_, x0_ = int(cyp) - rr, int(cxp) - rr
    yy, xx = np.mgrid[max(0, y0_):y0_ + 2 * rr, max(0, x0_):x0_ + 2 * rr]
    lx = (xx + 0.5 - cxp) * math.cos(phi) + (yy + 0.5 - cyp) * math.sin(phi)
    lz = -(xx + 0.5 - cxp) * math.sin(phi) + (yy + 0.5 - cyp) * math.cos(phi)
    m = (np.abs(lx) <= hxp) & (np.abs(lz) <= hzp)
    col = np.array([0.1, 0.65, 0.2]) if src >= 0 else np.array([0.95, 0.55, 0.1])
    hd[yy[m], xx[m]] = col
    gx_, gy_ = int(cxp + math.cos(phi) * hxp * 0.8), int(cyp + math.sin(phi) * hxp * 0.8)
    hd[gy_ - 1:gy_ + 1, gx_ - 1:gx_ + 1] = [0, 0, 0]      # gable (window) end
for x, z, why in placer.reject_pts:
    cxp, cyp = to_dbg(x, z)
    hd[int(cyp) - 1:int(cyp) + 2, int(cxp) - 1:int(cxp) + 2] = {'collision': [1, 0, 0], 'water': [0, 0, 1], 'empty': [0.4, 0.4, 0.4], 'frame': [0, 0, 0]}[why]
for (bx_, by_, ang, half, gap) in bridge_cells:              # bridges: magenta bar across the canal
    for t in np.linspace(-half - 3, half + 3, 60):
        for w_ in np.linspace(-gap / 2, gap / 2, 5):
            x_ = (bx_ - math.sin(ang) * t + math.cos(ang) * w_) * K
            y_ = (by_ + math.cos(ang) * t + math.sin(ang) * w_) * K
            if 0 <= int(y_) < hd.shape[0] and 0 <= int(x_) < hd.shape[1]:
                hd[int(y_), int(x_)] = [1, 0, 1]
imgutil.save(hd[180 * K:560 * K, 330 * K:700 * K], os.path.join(OUT, 'textures', 'houses_debug.png'))

# ---------------------------------------------------------------- outputs
os.makedirs(os.path.join(OUT, 'data'), exist_ok=True)
os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)

crop = img[fy0:fy1, fx0:fx1]
imgutil.save(crop, os.path.join(OUT, 'textures', 'map.jpg'), 'JPEG', 85, max_w=4096)

wm = water[fy0 // F:fy1 // F, fx0 // F:fx1 // F].astype(np.float32)
wm = box(wm, 1)  # soften the edge a little
imgutil.save(np.repeat(wm[..., None], 3, -1), os.path.join(OUT, 'textures', 'water.png'))

# Raised land: frame-local water mask -> boundary loops -> extruded mesh.
cx0, cy0 = fx0 // F, fy0 // F
wf = water_fine[cy0 * K:(fy1 // F) * K, cx0 * K:(fx1 // F) * K]
loops = landmesh.boundary_loops(wf, components, min_island=60 * K * K, eps=0.6)
nfaces = landmesh.build_land(loops, (0, 0, wf.shape[1], wf.shape[0]),
                         lambda cx, cy: to_world((cx / K + cx0) * F, (cy / K + cy0) * F),
                         LAND_HEIGHT, os.path.join(OUT, 'data', 'land.glb'))
print('land loops=%d faces=%d' % (len(loops), nfaces))

dbg = d.copy() * 0.55 + 0.45
dbg[roof] = [0.85, 0.15, 0.1]
dbg[green] = [0.2, 0.6, 0.2]
dbg[water] = [0.15, 0.35, 0.9]
dbg[city & ~roof & ~water & ~green] *= np.array([1.0, 0.95, 0.75])

# Classification texture for the scene's debug mode (cropped to the frame):
# roof red, garden green, traced water pale blue, final (straightened) water blue.
cls = d * 0.45 + 0.5
cls[water_raw] = [0.62, 0.78, 1.0]
cls[water] = [0.15, 0.35, 0.9]
cls[roof] = [0.85, 0.15, 0.1]
cls[green] = [0.2, 0.6, 0.2]
cls[city & ~roof & ~water & ~green] *= np.array([1.0, 0.95, 0.75])
imgutil.save(cls[fy0 // F:fy1 // F, fx0 // F:fx1 // F], os.path.join(OUT, 'textures', 'classes.png'))
for (x, y) in contour:
    dbg[max(0, y - 1):y + 2, max(0, x - 1):x + 2] = [0, 0, 0]
for lm in LANDMARKS:
    x, y = lm['px'][0] // F, lm['px'][1] // F
    dbg[y - 3:y + 4, x - 3:x + 4] = [1, 0, 1]
imgutil.save(dbg, os.path.join(OUT, 'textures', 'debug.jpg'), 'JPEG')

# canal debug: traced water (pale), river (mid), straightened result (dark edge)
cd = np.repeat(np.repeat(d * 0.5 + 0.5, K, 0), K, 1)
raw_f = np.repeat(np.repeat(water_raw, K, 0), K, 1)
cd[raw_f] = [0.7, 0.8, 1.0]
cd[np.repeat(np.repeat(river, K, 0), K, 1)] = [0.5, 0.6, 0.9]
edge = water_fine & ~(np.roll(water_fine, 1, 0) & np.roll(water_fine, -1, 0) & np.roll(water_fine, 1, 1) & np.roll(water_fine, -1, 1))
cd[edge] = [0.0, 0.1, 0.5]
for a, b, h in canal_segs:
    for t in np.linspace(0, 1, 40):
        x, y = ((a + (b - a) * t) * K).astype(int)
        cd[y, x] = [1, 0, 0]
imgutil.save(cd[100 * K:600 * K, 230 * K:760 * K], os.path.join(OUT, 'textures', 'canals_debug.png'))

# ---------------------------------------------------- editor seed data
# Natural water (rivers) as polygons and the canal runs chained into
# polylines; the browser editor seeds scene.json from these.
river_polys = []
lab_r, sz_r = components(river)
for k_ in range(1, len(sz_r)):
    if sz_r[k_] < 40:
        continue
    loop = landmesh._simplify_closed(landmesh._trace(lab_r == k_), 0.8)
    if len(loop) >= 4:
        river_polys.append([list(cell_world(x, y)) for (x, y) in loop])


def chain_canals(segs, tol=0.6, wtol=0.3):
    """Join canal runs that share end points (and width) into polylines."""
    key = lambda p: (round(p[0] / tol), round(p[1] / tol))
    ends = {}
    for i, (a, b, h) in enumerate(segs):
        ends.setdefault(key(a), []).append((i, 0))
        ends.setdefault(key(b), []).append((i, 1))
    used = [False] * len(segs)
    lines = []

    def nxt(p, h):
        for j, e in ends.get(key(p), []):
            if not used[j] and abs(segs[j][2] - h) <= wtol and len(ends[key(p)]) == 2:
                return j, e
        return None

    for i, (a, b, h) in enumerate(segs):
        if used[i]:
            continue
        used[i] = True
        pts = [a, b]
        for forward in (True, False):            # grow at both ends
            while True:
                tip = pts[-1] if forward else pts[0]
                m = nxt(tip, h)
                if not m:
                    break
                j, e = m
                used[j] = True
                other = segs[j][1 - e]
                if forward:
                    pts.append(other)
                else:
                    pts.insert(0, other)
        lines.append({'points': [list(to_world(p[0] * F, p[1] * F)) for p in pts],
                      'width': round(2 * h * F * M_PER_PX, 1)})
    return lines


canal_lines = chain_canals(canal_segs)
print('editor seed: canal lines=%d rivers=%d' % (len(canal_lines), len(river_polys)))

x0w, z0w = to_world(fx0, fy0)
x1w, z1w = to_world(fx1, fy1)
layout = {
    'source': 'Joan Blaeu, Plattegrond van de stad Gouda binnen de singels, ca. 1650 (Wikimedia Commons, public domain)',
    'metersPerPixel': M_PER_PX,
    'landHeight': LAND_HEIGHT,
    'clearance': CLEARANCE,
    # houses: [x, z, rotY, variant, heightScale, depthScale, widthScale, canalIndex or -1 for infill]
    'houseVariants': houselib.VARIANTS,
    'centerPx': CENTER,
    'ground': {'x0': x0w, 'z0': z0w, 'x1': x1w, 'z1': z1w},
    'wall': [list(cell_world(x, y)) for (x, y) in contour],
    # straightened canal runs: [ax, az, bx, bz, width_m]
    'canals': [[*to_world(a[0] * F, a[1] * F), *to_world(b[0] * F, b[1] * F), round(2 * h * F * M_PER_PX, 1)]
               for (a, b, h) in canal_segs],
    'bridges': bridges,
    'canalLines': canal_lines,     # editor seed: chained canal polylines
    'rivers': river_polys,         # editor seed: natural water polygons
    'houses': houses,
    'trees': trees,
    'landmarks': [dict(lm, pos=list(to_world(*lm['px']))) for lm in LANDMARKS],
}
with open(os.path.join(OUT, 'data', 'layout.json'), 'w') as fh:
    json.dump(layout, fh, separators=(',', ':'))
print('OK houses=%d trees=%d wall=%d' % (len(houses), len(trees), len(contour)))
