"""
House placement: rows along the canal quays first, then infill of the other
built-up areas, with a footprint collision test so no two buildings overlap.

Everything here is in world metres (x, z).  A footprint is an oriented box:
centre, angle phi of its +X axis in the x-z plane (direction (cos phi, sin phi)),
half extents (hx along +X, hz across).  A house's +X end is its street gable
with door and windows; three.js rotation.y = -phi.
"""
import math
import random
from house_specs import VARIANTS, footprint

QUAY = 5.0            # quay street between the canal bank and the facades (m)
GAP = 0.15            # gap between neighbouring roofs in a row (m)
ALLEY_CHANCE = 0.08   # chance of a narrow alley after a house
ALLEY = (2.0, 3.5)    # alley width range (m)
CELL = 16.0           # spatial-hash cell size (m)
MARGIN = 0.05         # extra clearance around every footprint (m)


class Footprints:
    """Oriented boxes in a spatial hash, with a separating-axis overlap test."""

    def __init__(self):
        self.grid = {}
        self.boxes = []

    @staticmethod
    def make(x, z, phi, hx, hz):
        c, s = math.cos(phi), math.sin(phi)
        return (x, z, (c, s), (-s, c), hx, hz, math.hypot(hx, hz))

    def _cells(self, b):
        x, z, r = b[0], b[1], b[6]
        for i in range(int((x - r) // CELL), int((x + r) // CELL) + 1):
            for j in range(int((z - r) // CELL), int((z + r) // CELL) + 1):
                yield (i, j)

    @staticmethod
    def _overlap(a, b):
        dx, dz = b[0] - a[0], b[1] - a[1]
        if math.hypot(dx, dz) > a[6] + b[6]:
            return False
        for ax in (a[2], a[3], b[2], b[3]):
            ra = a[4] * abs(ax[0] * a[2][0] + ax[1] * a[2][1]) + a[5] * abs(ax[0] * a[3][0] + ax[1] * a[3][1])
            rb = b[4] * abs(ax[0] * b[2][0] + ax[1] * b[2][1]) + b[5] * abs(ax[0] * b[3][0] + ax[1] * b[3][1])
            if abs(dx * ax[0] + dz * ax[1]) >= ra + rb:
                return False
        return True

    def hits(self, b):
        seen = set()
        for c in self._cells(b):
            for k in self.grid.get(c, ()):
                if k not in seen:
                    seen.add(k)
                    if self._overlap(b, self.boxes[k]):
                        return True
        return False

    def add(self, b):
        k = len(self.boxes)
        self.boxes.append(b)
        for c in self._cells(b):
            self.grid.setdefault(c, []).append(k)

    def try_add(self, b):
        if self.hits(b):
            return False
        self.add(b)
        return True


def corners(b, inset=0.0):
    x, z, u, v, hx, hz = b[:6]
    hx, hz = max(0.0, hx - inset), max(0.0, hz - inset)
    return [(x + su * hx * u[0] + sv * hz * v[0], z + su * hx * u[1] + sv * hz * v[1])
            for su in (-1, 0, 1) for sv in (-1, 0, 1)]


class Placer:
    """
    is_water(x, z) -> bool, built_up(x, z) -> 0..1 roof density from the map,
    inside(x, z) -> bool (within the map frame).
    """

    def __init__(self, fp, is_water, built_up, inside, min_built=0.18, rng=None):
        self.fp, self.is_water, self.built_up, self.inside = fp, is_water, built_up, inside
        self.min_built = min_built
        self.rng = rng or random.Random(1650)
        self.houses = []
        self.rejects = {'water': 0, 'empty': 0, 'collision': 0, 'frame': 0}
        self.reject_pts = []          # (x, z, reason) for canal-row candidates, for debugging
        self._phase = 'rows'

    def _ok_site(self, b):
        pts = corners(b, inset=0.3)
        if not all(self.inside(x, z) for x, z in pts):
            return self._reject(b, 'frame')
        if any(self.is_water(x, z) for x, z in pts):
            return self._reject(b, 'water')
        return True

    def _reject(self, b, why):
        self.rejects[why] += 1
        if self._phase == 'rows':
            self.reject_pts.append((b[0], b[1], why))
        return False

    def _new(self, x, z, phi, variant, sx, sz, hs, src):
        # round first, so the stored house is exactly the one that was tested
        x, z, phi, sx, sz = round(x, 2), round(z, 2), -round(-phi, 4), round(sx, 2), round(sz, 2)
        depth, width = footprint(variant, sx, sz)
        b = Footprints.make(x, z, phi, depth / 2 + MARGIN, width / 2 + MARGIN)
        if not self._ok_site(b):
            return False
        if not self.fp.try_add(b):
            return self._reject(b, 'collision')
        self.houses.append([round(x, 2), round(z, 2), round(-phi, 4), variant, round(hs, 2),
                            round(sx, 2), round(sz, 2), src])
        return True

    def canal_rows(self, canals, skip_side=None):
        """canals: [(ax, az, bx, bz, width_m)]. skip_side(x, z) -> True to leave a quay empty."""
        rng = self.rng
        for ci, (ax, az, bx, bz, w) in enumerate(canals):
            L = math.hypot(bx - ax, bz - az)
            if L < 6:
                continue
            ux, uz = (bx - ax) / L, (bz - az) / L
            for side in (-1, 1):
                nx, nz = -uz * side, ux * side             # from the canal towards this quay
                bank = w / 2 + QUAY                        # facade line offset
                mx, mz = (ax + bx) / 2 + nx * bank, (az + bz) / 2 + nz * bank
                if skip_side and skip_side(mx, mz):
                    continue
                phi = math.atan2(-nz, -nx)                 # +X (gable) faces the canal
                t = 0.4
                while True:
                    variant = rng.randrange(len(VARIANTS))
                    sx, sz = rng.uniform(0.92, 1.1), rng.uniform(0.9, 1.15)
                    depth, width = footprint(variant, sx, sz)
                    if t + width > L - 0.4:
                        break
                    tc = t + width / 2
                    off = bank + depth / 2
                    x, z = ax + ux * tc + nx * off, az + uz * tc + nz * off
                    if self.built_up(x, z) < self.min_built:
                        self._reject(Footprints.make(x, z, phi, 1, 1), 'empty')
                        t += width
                        continue
                    if self._new(x, z, phi, variant, sx, sz, rng.uniform(0.9, 1.25), ci):
                        t += width + GAP
                        if rng.random() < ALLEY_CHANCE:
                            t += rng.uniform(*ALLEY)
                    else:
                        t += 1.0

    def infill(self, candidates):
        """candidates: [(x, z, phi, density)] — phi already points outward. Densest first."""
        rng = self.rng
        self._phase = 'infill'
        for x, z, phi, dens in sorted(candidates, key=lambda c: -c[3]):
            for _ in range(3):
                jx, jz = rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5)
                variant = rng.randrange(len(VARIANTS))
                if self._new(x + jx, z + jz, phi, variant, rng.uniform(0.92, 1.1), rng.uniform(0.9, 1.15),
                             rng.uniform(0.85, 1.2), -1):
                    break
