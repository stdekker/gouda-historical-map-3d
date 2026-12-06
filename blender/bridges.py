"""
Find bridges: places where a street crosses a canal.

Blaeu draws a bridge as an arch where the canal's water stops and starts again
on the other side of the street.  In the traced water mask that is a dry gap of
roughly a street's width.  Two cases, depending on what the straightening did:

  A. the straightened canal runs through the gap: along its centre line the
     traced water is missing across the canal's width for a short stretch,
     with water on both sides;
  B. the gap split the canal: two canal ends face each other across a short
     dry gap.  Those get a connecting canal run (so the water passes under the
     bridge) plus the bridge.
  C. most decks are drawn over the water hatching, so the colour does not show
     them.  The street does: where a street crosses, the house rows on *both*
     quays have a gap at the same place along the canal.

All coordinates are analysis cells (x, y); the caller converts to metres.
"""
import math
import numpy as np

STEP = 0.5          # sampling step along the centre line (cells)


def _runs(flags):
    i, n = 0, len(flags)
    while i < n:
        if not flags[i]:
            i += 1
            continue
        j = i
        while j < n and flags[j]:
            j += 1
        yield i, j
        i = j


def detect(canal_segs, water, roof=None, min_gap=2.0, max_gap=12.0, max_wet=0.3, min_shoulder=0.6,
           max_end_gap=16.0, min_align=0.85, merge=6.0):
    """
    canal_segs: [(a, b, half)], a/b = np.array([x, y]) cells, half = half width.
    water: traced water mask (cells).
    Returns (bridges, connectors):
      bridges    [(x, y, angle, half, gap)]  centre, canal direction (radians,
                 image axes), canal half width, street width along the canal;
      connectors [(a, b, half)]  new canal runs closing case-B gaps.
    """
    H, W = water.shape
    end_list = []                                     # (point, outward dir, half, seg index)
    for k, (a, b, half) in enumerate(canal_segs):
        L = float(np.hypot(*(b - a)))
        if L > 0:
            u = (b - a) / L
            end_list += [(b, u, half, k), (a, -u, half, k)]

    def degree(p):
        return sum(1 for q, _, _, _ in end_list if abs(q[0] - p[0]) < 1.0 and abs(q[1] - p[1]) < 1.0)

    free_ends = [e for e in end_list if degree(e[0]) == 1]

    found = []
    # -- A: dry stretch inside a straightened canal run
    for a, b, half in canal_segs:
        L = float(np.hypot(*(b - a)))
        if L < 4:
            continue
        u = (b - a) / L
        v = np.array([-u[1], u[0]])
        n = int(L / STEP) + 1
        ts = np.linspace(0, L, n)
        across = np.linspace(-0.8 * half, 0.8 * half, max(3, int(1.6 * half / STEP) + 1))
        P = a[None, None, :] + ts[:, None, None] * u + across[None, :, None] * v
        xi = np.clip(P[..., 0].astype(int), 0, W - 1)
        yi = np.clip(P[..., 1].astype(int), 0, H - 1)
        wet = water[yi, xi].mean(axis=1)
        a_free, b_free = degree(a) == 1, degree(b) == 1
        for i, j in _runs(wet <= max_wet):
            t0, t1 = ts[i], ts[j - 1]
            gap = t1 - t0 + STEP
            if not (min_gap <= gap <= max_gap) or (i == 0 and a_free) or (j == n and b_free):
                continue
            before = wet[(ts >= t0 - 5) & (ts < t0 - 1)]
            after = wet[(ts > t1 + 1) & (ts <= t1 + 5)]
            if any(len(x) and x.mean() < min_shoulder for x in (before, after)):
                continue
            c = a + u * (t0 + t1) / 2
            found.append((float(c[0]), float(c[1]), math.atan2(u[1], u[0]), float(half), float(gap)))

    # -- C: street gaps facing each other in the house rows on both quays
    if roof is not None:
        found += _street_crossings(canal_segs, roof)

    # -- B: two canal ends facing each other across a street
    connectors = []
    used = set()
    pairs = []
    for i, (p, du, hp, kp) in enumerate(free_ends):
        for j, (q, dq, hq, kq) in enumerate(free_ends):
            if j <= i or kp == kq:
                continue
            d = q - p
            dist = float(np.hypot(*d))
            if not (min_gap <= dist <= max_end_gap):
                continue
            dn = d / dist
            if du @ dn >= min_align and dq @ -dn >= min_align:
                pairs.append((dist, i, j))
    for dist, i, j in sorted(pairs):
        if i in used or j in used:
            continue
        used |= {i, j}
        (p, _, hp, _), (q, _, hq, _) = free_ends[i], free_ends[j]
        half = min(hp, hq)
        connectors.append((p.copy(), q.copy(), half))
        c = (p + q) / 2
        d = q - p
        found.append((float(c[0]), float(c[1]), math.atan2(d[1], d[0]), float(half), dist))

    # merge duplicates (a bridge on a vertex is seen from both runs)
    out = []
    for f in sorted(found, key=lambda f: -f[4]):
        if all(math.hypot(f[0] - g[0], f[1] - g[1]) > merge for g in out):
            out.append(f)
    return out, connectors


def _street_crossings(canal_segs, roof, strip=(1.0, 6.0), min_street=1.5, max_street=5.0,
                      min_rows=0.45, shoulder=4.0, tol=2.0, min_len=12.0):
    """
    Roof profile along each quay (a strip from the bank inward); a street is a
    short roof-free run with built-up stretches on both sides.  A crossing is a
    street on one quay with a street on the other quay within `tol` cells.
    """
    H, W = roof.shape
    out = []
    for a, b, half in canal_segs:
        L = float(np.hypot(*(b - a)))
        if L < min_len:
            continue
        u = (b - a) / L
        v = np.array([-u[1], u[0]])
        n = int(L / STEP) + 1
        ts = np.linspace(0, L, n)
        streets = []
        for sgn in (1, -1):
            off = np.arange(half + strip[0], half + strip[1] + 1e-6, STEP) * sgn
            P = a[None, None, :] + ts[:, None, None] * u + off[None, :, None] * v
            xi = np.clip(P[..., 0].astype(int), 0, W - 1)
            yi = np.clip(P[..., 1].astype(int), 0, H - 1)
            prof = roof[yi, xi].mean(axis=1)             # roof share across the strip
            built = prof >= 0.25
            found = []
            for i, j in _runs(~built):
                t0, t1 = ts[i], ts[j - 1]
                w = t1 - t0 + STEP
                if not (min_street <= w <= max_street) or i == 0 or j == n:
                    continue
                pre = prof[(ts >= t0 - shoulder) & (ts < t0)]
                post = prof[(ts > t1) & (ts <= t1 + shoulder)]
                if len(pre) and len(post) and pre.mean() >= min_rows and post.mean() >= min_rows:
                    found.append(((t0 + t1) / 2, w))
            streets.append(found)
        for tm, w in streets[0]:
            match = [(abs(tm - t2), t2, w2) for t2, w2 in streets[1] if abs(tm - t2) <= tol]
            if match:
                _, t2, w2 = min(match)
                c = a + u * (tm + t2) / 2
                out.append((float(c[0]), float(c[1]), math.atan2(u[1], u[0]), float(half), float(max(w, w2))))
    return out
