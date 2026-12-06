"""
Straighten the traced water network into "dug" canals.

The colour-detected water mask is blobby: house facades bite into it and the
hatching leaves holes. Canals were dug by hand, so we rebuild them:

  water mask -> skeleton (Zhang-Suen) -> centre-line graph -> spurs pruned
             -> each path simplified to a few straight runs (Douglas-Peucker)
             -> each run gets one constant width (median of the local width)
             -> rasterised back as straight capsules at `k`x resolution.

Wide natural water (the IJssel, the river mouths) is kept as traced.
"""
import numpy as np

N8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def _shift(a, dy, dx):
    """a shifted so out[y, x] = a[y + dy, x + dx] (zero padded)."""
    H, W = a.shape
    out = np.zeros_like(a)
    ys, yd = (slice(dy, H), slice(0, H - dy)) if dy >= 0 else (slice(0, H + dy), slice(-dy, H))
    xs, xd = (slice(dx, W), slice(0, W - dx)) if dx >= 0 else (slice(0, W + dx), slice(-dx, W))
    out[yd, xd] = a[ys, xs]
    return out


def chessboard_distance(mask):
    """Distance (in cells, >= 1 inside) to the nearest non-mask cell."""
    d = np.zeros(mask.shape, np.int32)
    cur = mask.copy()
    k = 0
    while cur.any():
        k += 1
        d[cur] = k
        er = cur.copy()
        for dy, dx in N8:
            er &= _shift(cur, dy, dx)
        cur = er
    return d


def zhang_suen(mask):
    img = mask.astype(np.uint8).copy()
    while True:
        changed = False
        for step in (0, 1):
            P = [_shift(img, dy, dx) for dy, dx in
                 [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]]  # P2..P9
            B = sum(P)
            seq = P + [P[0]]
            A = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                c = (P[0] * P[2] * P[4] == 0) & (P[2] * P[4] * P[6] == 0)
            else:
                c = (P[0] * P[2] * P[6] == 0) & (P[0] * P[4] * P[6] == 0)
            rem = (img == 1) & (B >= 2) & (B <= 6) & (A == 1) & c
            if rem.any():
                img[rem] = 0
                changed = True
        if not changed:
            return img.astype(bool)


def _ring_components(nb):
    """number of 8-connected groups among the set neighbour offsets"""
    nb = list(nb)
    seen, groups = set(), 0
    for a in nb:
        if a in seen:
            continue
        groups += 1
        stack = [a]
        seen.add(a)
        while stack:
            c = stack.pop()
            for b in nb:
                if b not in seen and max(abs(b[0] - c[0]), abs(b[1] - c[1])) == 1:
                    seen.add(b)
                    stack.append(b)
    return groups


def thin8(skel):
    """Remove staircase pixels so lines are strictly 1 px (8-connected)."""
    sk = skel.copy()
    H, W = sk.shape
    changed = True
    while changed:
        changed = False
        for y, x in zip(*np.nonzero(sk)):
            nb = [(dy, dx) for dy, dx in N8
                  if 0 <= y + dy < H and 0 <= x + dx < W and sk[y + dy, x + dx]]
            if len(nb) >= 2 and _ring_components(nb) == 1:
                # keep if removing would turn a neighbour into a new endpoint-only stub
                sk[y, x] = False
                changed = True
    return sk


def skeleton_paths(skel):
    """Split a skeleton into paths between endpoints/junctions (and pure loops)."""
    H, W = skel.shape
    nbc = sum(_shift(skel.astype(np.uint8), dy, dx) for dy, dx in N8) * skel
    node = skel & (nbc != 2)
    pix = set(zip(*np.nonzero(skel)))
    nodes = set(zip(*np.nonzero(node)))

    def nbrs(p):
        y, x = p
        return [(y + dy, x + dx) for dy, dx in N8 if (y + dy, x + dx) in pix]

    visited = set()
    paths = []
    for n in nodes:
        for nb in nbrs(n):
            if nb in visited or (nb in nodes and (nb, n) in visited):
                continue
            path = [n, nb]
            if nb in nodes:
                visited.add((n, nb))
                paths.append(path)
                continue
            visited.add(nb)
            prev, cur = n, nb
            while cur not in nodes:
                nxt = [q for q in nbrs(cur) if q != prev and q not in visited or (q in nodes and q != prev)]
                if not nxt:
                    break
                nxt.sort(key=lambda q: q not in nodes)  # prefer stepping onto a node
                prev, cur = cur, nxt[0]
                path.append(cur)
                if cur not in nodes:
                    visited.add(cur)
            paths.append(path)
    # loops with no node on them
    for p in pix:
        if p in nodes or p in visited:
            continue
        path, prev, cur = [p], None, p
        visited.add(p)
        while True:
            nxt = [q for q in nbrs(cur) if q != prev and q not in visited]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            visited.add(cur)
            path.append(cur)
        path.append(p)
        paths.append(path)
    return paths, nbc


def _dp_idx(pts, eps, i0, i1, keep):
    if i1 <= i0 + 1:
        return
    a, b = pts[i0], pts[i1]
    ab = b - a
    L = np.hypot(*ab)
    q = pts[i0 + 1:i1] - a
    d = np.abs(ab[0] * q[:, 1] - ab[1] * q[:, 0]) / L if L > 0 else np.hypot(q[:, 0], q[:, 1])
    j = int(np.argmax(d))
    if d[j] > eps:
        m = i0 + 1 + j
        keep.add(m)
        _dp_idx(pts, eps, i0, m, keep)
        _dp_idx(pts, eps, m, i1, keep)


def paint(out, segs, k):
    """Rasterise straight canal runs (capsules) into `out` (k x the cell grid)."""
    Hk, Wk = out.shape
    for a, b, half in segs:
        a2, b2, h2 = a * k, b * k, half * k
        x0 = int(max(0, min(a2[0], b2[0]) - h2 - 1)); x1 = int(min(Wk, max(a2[0], b2[0]) + h2 + 2))
        y0 = int(max(0, min(a2[1], b2[1]) - h2 - 1)); y1 = int(min(Hk, max(a2[1], b2[1]) + h2 + 2))
        if x1 <= x0 or y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1]
        px, py = xx + 0.5, yy + 0.5
        ab = b2 - a2
        L2 = ab @ ab
        t = np.clip(((px - a2[0]) * ab[0] + (py - a2[1]) * ab[1]) / L2, 0, 1) if L2 > 0 else 0
        dist = np.hypot(px - (a2[0] + t * ab[0]), py - (a2[1] + t * ab[1]))
        out[y0:y1, x0:x1] |= dist <= h2
    return out


def straighten(water, k=2, river_half=14, eps=2.5, prune=12, min_half=1.5):
    """
    water: bool mask (cells). Returns (clean mask at k x resolution, segments).
    river_half: half-width (cells) above which water counts as natural river.
    eps: max deviation (cells) of a straight run from the traced centre line.
    """
    H, W = water.shape
    d = chessboard_distance(water)
    core = d >= river_half
    # river = water within reach of a wide core (grow the core by its own width)
    grow = core.copy()
    for _ in range(river_half + 4):
        g = grow.copy()
        for dy, dx in N8:
            g |= _shift(grow, dy, dx)
        grow = g
    river = grow & water

    # fill hatching holes / facade bites before measuring and thinning
    solid = water.copy()
    for _ in range(2):
        g = solid.copy()
        for dy, dx in N8:
            g |= _shift(solid, dy, dx)
        solid = g
    for _ in range(2):
        e = solid.copy()
        for dy, dx in N8:
            e &= _shift(solid, dy, dx)
        solid = e
    solid |= water
    d = chessboard_distance(solid)

    skel = thin8(zhang_suen(solid))
    paths, nbc = skeleton_paths(skel)
    paths = [p for p in paths if len(p) >= 2]

    def cluster_of(nodes_mask):
        """label 8-connected node pixels -> dict pixel -> cluster id"""
        lab = {}
        cid = 0
        for p in zip(*np.nonzero(nodes_mask)):
            if p in lab:
                continue
            cid += 1
            stack = [p]
            lab[p] = cid
            while stack:
                y, x = stack.pop()
                for dy, dx in N8:
                    q = (y + dy, x + dx)
                    if q not in lab and 0 <= q[0] < H and 0 <= q[1] < W and nodes_mask[q]:
                        lab[q] = cid
                        stack.append(q)
        return lab

    node_lab = cluster_of(skel & (nbc != 2))
    free = {p for p in node_lab if nbc[p] == 1}

    def end_key(p):
        return node_lab.get(p)

    # prune spurs, then merge chains through clusters where exactly two paths meet
    for _ in range(3):
        deg = {}
        for p in paths:
            for e in (p[0], p[-1]):
                deg[end_key(e)] = deg.get(end_key(e), 0) + 1
        kept = []
        for p in paths:
            spur = (p[0] in free or p[-1] in free or deg.get(end_key(p[0]), 0) == 1 or deg.get(end_key(p[-1]), 0) == 1)
            if spur and len(p) < max(prune, 3 * np.median([d[q] for q in p])):
                continue
            kept.append(p)
        paths = kept
        merged = True
        while merged:
            merged = False
            ends = {}
            for i, p in enumerate(paths):
                for side, e in ((0, p[0]), (1, p[-1])):
                    k_ = end_key(e)
                    if k_ is not None:
                        ends.setdefault(k_, []).append((i, side))
            for k_, lst in ends.items():
                if len(lst) == 2 and lst[0][0] != lst[1][0]:
                    (i, si), (j, sj) = lst
                    a = paths[i] if si == 1 else paths[i][::-1]      # a ends at the cluster
                    b = paths[j] if sj == 0 else paths[j][::-1]      # b starts at the cluster
                    paths[i] = a + b
                    paths.pop(j)
                    merged = True
                    break

    segs = []
    for p in paths:
        pts = np.array([(x + 0.5, y + 0.5) for (y, x) in p], float)
        hw = np.array([d[q] for q in p], float)
        if len(pts) < 2:
            continue
        keep = {0, len(pts) - 1}
        _dp_idx(pts, eps, 0, len(pts) - 1, keep)
        idx = sorted(keep)
        # one width per canal: median over its non-river stretch
        inner = [h for q, h in zip(p, hw) if not river[q]]
        if not inner:
            continue
        half = max(min_half, float(np.median(inner)) - 0.25)
        for i0, i1 in zip(idx[:-1], idx[1:]):
            mid = (pts[i0] + pts[i1]) / 2
            if river[int(mid[1]), int(mid[0])]:
                continue                    # natural water handles itself
            segs.append((pts[i0], pts[i1], half))

    out = np.repeat(np.repeat(river, k, 0), k, 1)
    paint(out, segs, k)
    return out, segs, river
