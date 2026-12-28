"""Smalschepen, c.1650. Metres, Z up, origin at water level, bow at +X, port at +Y.
Run blender/run.sh blender/make_ships.py blender/assets --force
then blender/run.sh blender/update_assets.py ship boat.

ship.blend  under sail: spritsail and staysail set, port leeboard lowered.
boat.blend  at rest: sail stowed on the hatches, sprit standing, both leeboards
            up, a rowing boat with barrels alongside.

Documented (Witsen 1671, p. 171, in Amsterdam feet of 0.283 m): a smalschip is
60 ft long, 16 ft wide, 14 ft across the flat bottom and 7 ft deep. Van Yk (1697):
it differs from a wijdschip only in being narrow enough to pass through Gouda,
so through the Donkere Sluis (see make_sluis.py).
From drawings of the period (listed in docs/guide.md): sheer, tall rudder, arched
hatches between side decks, hood and chimney before the mast, rubbing timbers
on the bow, and the rig. Mast place and spar lengths are scaled from the etching
of the ship at rest, taking the hull as 60 ft.
Estimated: draught 0.95 m, bulwark heights, leeboard size, colours, deck fittings.
"""
import sys
from math import cos, sin, pi, radians, sqrt, hypot
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
folder = Path(args[0])
for name in ('ship', 'boat'):
    if (folder / f'{name}.blend').exists() and '--force' not in args:
        raise FileExistsError(folder / f'{name}.blend')

FOOT = .283133
LENGTH, BEAM, FLAT = 60*FOOT, 16*FOOT, 14*FOOT
DRAUGHT = .95
MAST_X = LENGTH*.2              # .3 of the length from the stem
HOUNDS, TRUCK = 12.1, 16.4      # top of the lower mast, top of the pole
SPRIT = 17.1
HATCH = (2.45, -4.15, 1.36)     # fore end, after end, half width
COCKPIT = (-4.4, -7.0)

PALETTE = {
    'oak': '735a3e', 'oak dark': '664e34', 'tar': '33291f', 'wale': '3b2e22',
    'deck': '95805f', 'deck dark': '877252', 'hatch': '7f6648', 'hatch dark': '72593d',
    'spar': '8c7048', 'rope': '5b4a35', 'iron': '26282b',
    'cloth': 'ddd2b6', 'cloth seam': 'd6cbad',
    'flag red': '9e3b2c', 'flag white': 'e2dcc8', 'flag blue': '35506f'}


# --------------------------------------------------------------- mesh parts
def begin(name):
    global asset, vertices, faces
    asset, vertices, faces = name, [], []


def add(points, polygons, mat):
    """One part, its normals made consistent. mat: a name, or one per polygon."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in points]
    names = [mat]*len(polygons) if isinstance(mat, str) else mat
    order = list(PALETTE)
    for polygon, m in zip(polygons, names):
        bm.faces.new([vs[i] for i in polygon]).material_index = order.index(m)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.verts.index_update()
    k = len(vertices)
    vertices.extend(tuple(v.co) for v in bm.verts)
    faces.extend(([k+v.index for v in f.verts], order[f.material_index]) for f in bm.faces)
    bm.free()


def loft(loops, mat, closed=True, caps=True):
    """Skin over matching loops of points. mat: a name, or f(loop, side)."""
    n = len(loops[0])
    points = [p for loop in loops for p in loop]
    polygons, names = [], []
    for i in range(len(loops)-1):
        for j in range(n if closed else n-1):
            k = (j+1) % n
            polygons.append((i*n+j, i*n+k, (i+1)*n+k, (i+1)*n+j))
            names.append(mat if isinstance(mat, str) else mat(i, j))
    if caps:
        end = mat if isinstance(mat, str) else mat(0, 0)
        polygons += [tuple(range(n)), tuple(range(len(points)-n, len(points)))]
        names += [end, end]
    add(points, polygons, names)


def cloth(loops, mat):
    """Sailcloth, 2.5 cm thick: the viewer's shadow bias needs a face on either side.
    Both faces are cut along the same diagonals, or one pokes through the other."""
    n, m = len(loops[0]), len(loops)
    points = [(x, y+d, z) for d in (0, .025) for line in loops for x, y, z in line]
    polygons, names = [], []
    for i in range(m-1):
        for j in range(n-1):
            a, b, c, d = i*n+j, i*n+j+1, (i+1)*n+j+1, (i+1)*n+j
            for k in (0, n*m):
                polygons += [(a+k, b+k, c+k), (a+k, c+k, d+k)]
                names += [mat if isinstance(mat, str) else mat(i, j)]*2
    rim = [i*n for i in range(m)]+[(m-1)*n+j for j in range(1, n)]
    rim += [i*n+n-1 for i in range(m-2, -1, -1)]+list(range(n-2, 0, -1))
    for a, b in zip(rim, rim[1:]+rim[:1]):
        polygons.append((a, b, b+n*m, a+n*m))
        names.append(names[0])
    add(points, polygons, names)


def ring(centre, axis, r, sides):
    axis = Vector(axis).normalized()
    side = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < .95 else Vector((1, 0, 0))).normalized()
    up = side.cross(axis)
    return [tuple(Vector(centre)+r*(cos(t)*side+sin(t)*up))
            for t in [2*pi*(i+.5)/sides for i in range(sides)]]


def rod(mat, a, b, r, r1=None, sides=8):
    axis = Vector(b)-Vector(a)
    loft([ring(a, axis, r, sides), ring(b, axis, r if r1 is None else r1, sides)], mat)


def rope(*points, r=.022):
    for a, b in zip(points, points[1:]):
        rod('rope', a, b, r, sides=3)


def block(p, size=.12):
    """Pulley block or deadeye."""
    x, y, z = p
    rod('wale', (x, y, z-size), (x, y, z+size), size*.75, sides=6)


def beam(mat, a, b, w, h):
    """Squared timber, w across and h the other way."""
    a, b = Vector(a), Vector(b)
    d = (b-a).normalized()
    s = d.cross(Vector((0, 0, 1)) if abs(d.z) < .95 else Vector((0, 1, 0))).normalized()
    u = s.cross(d)
    loft([[tuple(c+s*i*w/2+u*j*h/2) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
          for c in (a, b)], mat)


def slab(mat, outline, thick, place):
    """Flat (u, v) outline, given a thickness and put in place by place(u, v, w)."""
    loft([[place(u, v, w) for u, v in outline] for w in (-thick/2, thick/2)], mat)


def mix(a, b, k):
    return tuple(p+(q-p)*k for p, q in zip(a, b))


# --------------------------------------------------------------------- hull
class Hull:
    """Waterlines at each height t (0 bottom, 1 rail) run from sternpost to stem;
    s goes from -1 to 1 along each of them."""

    def __init__(self, stern, stem, half, flat, bottom, rail, fullness, at=(0, 0)):
        self.stern, self.stem = stern, stem     # x at height t
        self.half, self.flat, self.bottom, self.rail = half, flat, bottom, rail
        self.fullness, self.at = fullness, at

    def point(self, s, t, out=0):
        end = self.stem(t) if s > 0 else self.stern(t)
        x = abs(s)*end
        a, b = self.fullness[s > 0]             # exponents at the bottom, at the rail
        k = min(1, t*1.25)
        p, q = a[0]+(b[0]-a[0])*k, a[1]+(b[1]-a[1])*k
        # flat bottom, tight bilge, nearly upright sides that lean in at the rail
        bilge = min(1, t/.3)
        y = self.flat+(self.half-self.flat)*sqrt(1-(1-bilge)**2)
        y -= .1*self.half*max(0, t-.75)
        y *= max(0, 1-abs(s)**p)**(1/q)
        z = self.bottom+(self.rail(x)-self.bottom)*t
        # out: distance off the planking, along the outline
        if out:
            length = abs(end)
            slope = abs(s)**4*2.2
            n = hypot(1, slope)
            x += out*slope/n*(1 if s > 0 else -1)*min(1, length)
            y += out/n*min(1, y/.05) if y > 0 else 0
        return x, y, z

    def side(self, x, t=1, out=0):
        """Point on the port side at a given x."""
        lo, hi = -1, 1
        for _ in range(30):
            s = (lo+hi)/2
            if self.point(s, t)[0] < x:
                lo = s
            else:
                hi = s
        return self.point(s, t, out)

    def place(self, p, side=1):
        return p[0]+self.at[0], p[1]*side+self.at[1], p[2]


def stations(n, extra=()):
    return sorted({round(sin(pi/2*i/n), 5) for i in range(-n, n+1)} | set(extra))


def build_hull(hull, S, levels, strake, floor, thick, strips):
    """Closed shell: planking, rail and bulwark, and the deck at floor(s, x)."""
    loops, deck = [], 2*strips
    for s in S:
        outer = [hull.point(s, t) for t in levels]
        inner = []
        x, y, z = hull.point(s*(1-thick*1.4/abs(hull.stem(1))), 1)
        y = max(0, y-thick)
        zf = floor(s, x)
        # the planking falls in below the rail: keep the floor inside it
        within = hull.point(s, (zf-hull.bottom)/(z-hull.bottom))[1]-thick*.6
        low = max(0, min(y, within))
        half = [(x, y, z), (x, low, zf)]
        port = outer+half
        across = [(x, low*(1-2*i/deck), zf) for i in range(1, deck)]
        star = [(a, -b, c) for a, b, c in reversed(port)]
        loops.append([hull.place(p) for p in port+across+star])
    n, m = len(levels), len(loops[0])

    def paint(i, j):
        j = min(j, m-2-j) if j != m-1 else -1
        if j < 0:
            return 'tar'
        if j < n-1:
            return strake(j)
        if j < n+1:
            return 'oak dark'
        return ('deck', 'deck dark')[(j-n-1) % 2]
    loft(loops, paint, caps=False)


def band(hull, S, t0, t1, out, mat, side):
    """A wale or rail proud of the planking. t0, t1: heights as t, or f(s)."""
    loops = []
    for s in S:
        a, b = [t(s) if callable(t) else t for t in (t0, t1)]
        loops.append([hull.place(p, side) for p in (
            hull.point(s, a, -.02), hull.point(s, a, out), hull.point(s, b, out), hull.point(s, b, -.02))])
    loft(loops, mat)


def rail_height(x):
    k = (x+.4)/(LENGTH/2)
    return 1.36+(1.0 if k < 0 else .92)*abs(k)**2.1


SHIP = Hull(stern=lambda t: -(7.75+.45*t), stem=lambda t: 6.5+(LENGTH/2-6.5)*sin(pi/2*t),
            half=BEAM/2-.06, flat=FLAT/2, bottom=-DRAUGHT, rail=rail_height,
            fullness={True: ((2.2, 1.25), (3.6, 1.9)), False: ((1.9, 1.1), (3.8, 1.9))})


def deck_height(x):
    return rail_height(x)-.34


def smalschip():
    ends = [COCKPIT[0]/8.2, COCKPIT[1]/8.2]
    S = stations(15, [e+d for e in ends for d in (-.004, .004)])

    def floor(s, x):
        if ends[1] < s < ends[0]:
            return rail_height(-6)-.85              # steering well
        return deck_height(x)
    levels = [0, .04, .1, .18, .3, .4, .5, .6, .7, .8, .9, 1]
    build_hull(SHIP, S, levels, lambda j: 'tar' if j < 4 else ('oak', 'oak dark')[j % 2], floor, .1, 5)
    for side in (1, -1):
        band(SHIP, S, .7, .8, .08, 'wale', side)
        band(SHIP, S, .97, 1.035, .06, 'wale', side)
    # stem and sternpost
    for end, proud, top in ((SHIP.stem, .2, .5), (SHIP.stern, -.12, .1)):
        loops = []
        for i in range(9):
            t = i/8
            x = end(t)
            z = SHIP.point(1 if x > 0 else -1, t)[2]+(top if i == 8 else 0)
            back = x-proud*.8
            loops.append([(back, -.1, z), (x+proud, -.08, z), (x+proud, .08, z), (back, .1, z)])
        loft(loops, 'wale')
    rudder()
    hatches()
    foredeck()
    # thwart in the steering well
    z = floor(-.7, -6)
    half = SHIP.side(-6.8, .6)[1]-.15
    beam('oak', (-6.6, -half, z+.42), (-6.6, half, z+.42), .34, .07)


def rudder():
    a, b = SHIP.stern(0)-.12, SHIP.stern(1)-.12
    top = rail_height(-8.2)
    line = lambda z: a+(b-a)*(z+DRAUGHT)/(top+DRAUGHT)         # along the sternpost
    zs = [-.9, 0, top-.35, top+.42]
    outline = [(line(z), z) for z in zs]
    outline += [(line(zs[3])-.5, zs[3]), (line(zs[2])-.62, zs[2]), (line(0)-1.42, 0), (line(-.9)-1.6, -.9)]
    slab('tar', outline, .13, lambda u, v, w: (u, w, v))
    for z in (.35, 1.15, 1.9):
        beam('iron', (line(z)+.2, 0, z), (line(z)-.55, 0, z), .17, .07)
    z = zs[3]-.14
    rod('oak', (line(z)-.42, 0, z), (-5.7, .12, z-.38), .075, .05, 6)


def hatches():
    """Arched hatch boards over the hold, between the side decks."""
    x0, x1, half = HATCH
    n = 9
    arch = [half*cos(pi*i/8) for i in range(9)]

    def profile(x, grow=0):
        z = deck_height(x)
        hood = [((half+grow)*y/half, z+.3+grow+.42*sqrt(max(0, 1-(y/half)**2))) for y in arch]
        return [(x, half+grow, z-.03)]+[(x, y, h) for y, h in hood]+[(x, -half-grow, z-.03)]
    for i in range(n):
        a, b = x0+(x1-x0)*i/n, x0+(x1-x0)*(i+1)/n
        loft([profile(a), profile(b)], ('hatch', 'hatch dark')[i % 2])
    for i in range(n+1):
        x = x0+(x1-x0)*i/n
        loft([profile(x-.045, .035), profile(x+.045, .035)], 'oak dark')


def foredeck():
    z = deck_height(MAST_X)
    half = SHIP.side(MAST_X)[1]
    beam('wale', (MAST_X-.3, -half+.05, z+.12), (MAST_X-.3, half-.05, z+.12), .3, .26)     # mast beam
    for y in (-.27, .27):                                                                # tabernacle
        beam('oak dark', (MAST_X, y, z-.05), (MAST_X, y, z+1.25), .14, .42)
    # hood over the way down to the living space, open aft
    x0, x1, r = 5.5, 4.55, .52
    base = deck_height(x0)-.05
    hood = [(r*cos(pi*i/8), base+.42+r*.85*sin(pi*i/8)) for i in range(9)]
    outline = [(r, base)]+hood+[(-r, base)]
    loft([[(x, y, h) for y, h in outline] for x in (x0, x1)], 'oak')
    loft([[(x, y*.76, base+(h-base)*.86) for y, h in outline] for x in (x1+.05, x1-.015)], 'tar')
    # wooden chimney of the hearth below
    x, y = 4.35, -.95
    beam('oak dark', (x, y, base), (x, y, base+1.15), .3, .3)
    beam('tar', (x, y, base+1.15), (x, y, base+1.23), .38, .38)
    # windlass
    x, z = 6.45, deck_height(6.45)
    for y in (-.85, .85):
        beam('oak dark', (x, y, z-.05), (x, y, z+.72), .16, .3)
    rod('oak', (x, -.95, z+.5), (x, .95, z+.5), .15, sides=8)
    for y, t in ((-.4, .5), (.35, 2)):
        rod('spar', (x, y, z+.5), (x+.6*cos(t), y, z+.5+.6*sin(t)), .03, sides=4)


# ---------------------------------------------------------------------- rig
def spars(swing):
    """Mast, sprit and standing rigging. swing: sprit angle off the centre line, to port."""
    z = deck_height(MAST_X)
    rod('spar', (MAST_X, 0, z), (MAST_X, 0, HOUNDS), .17, .12)
    rod('spar', (MAST_X, 0, HOUNDS), (MAST_X, 0, TRUCK), .09, .04, 6)
    rod('wale', (MAST_X, 0, HOUNDS-.3), (MAST_X, 0, HOUNDS), .16, .18)
    rod('wale', (MAST_X, 0, TRUCK), (MAST_X, 0, TRUCK+.12), .09, sides=6)
    foot = Vector((MAST_X-.1, -.32, z+.75))
    rise = radians(61)
    peak = foot+SPRIT*Vector((-cos(rise)*cos(swing), cos(rise)*sin(swing), sin(rise)))
    middle = foot.lerp(peak, .5)
    rod('spar', foot, middle, .1, .12)
    rod('spar', middle, peak, .12, .06)
    rope((MAST_X, 0, z+1.6), foot, r=.035)
    # forestay with its tackle at the stem head
    stay = Vector((MAST_X+.1, 0, HOUNDS-.1)), Vector((LENGTH/2+.1, 0, rail_height(8.4)+.4))
    rope(*stay, r=.03)
    block(stay[0].lerp(stay[1], .93))
    for side in (1, -1):
        for x in (MAST_X-.15, MAST_X-.65, MAST_X-1.15):
            a = SHIP.side(x, 1, .1)
            a = (a[0], a[1]*side, a[2])
            rope((MAST_X, .1*side, HOUNDS-.25), a, r=.026)
            block((a[0], a[1], a[2]+.12), .09)
        # vangs from the peak: a pendant, then a tackle down to the quarter
        q = SHIP.side(-6.3 if side > 0 else -6.7)
        q = Vector((q[0], q[1]*side, q[2]))
        top = q.lerp(peak, .42)
        rope(peak, top)
        block(top)
        rope(top, q)
        rope(top, q+Vector((.55, 0, -.06)))
    # tackle that carries the sprit
    lift = foot.lerp(peak, .57)
    rope((MAST_X-.1, 0, HOUNDS-.1), lift, r=.03)
    block(lift.lerp(Vector((MAST_X-.1, 0, HOUNDS-.1)), .8))
    block(lift.lerp(Vector((MAST_X-.1, 0, HOUNDS-.1)), .12))
    return foot, peak, stay


def sail(corners, columns, rows, belly):
    """Cloths between tack, throat, peak and clew, filled towards port."""
    tack, throat, peak, clew = [Vector(c) for c in corners]
    grid = []
    for i in range(columns+1):
        u = i/columns
        line = []
        for j in range(rows+1):
            v = j/rows
            p = tack.lerp(clew, u).lerp(throat.lerp(peak, u), v)
            fill = 4*u**.8*(1-u)**.85*(1-abs(2*v-.75)**2.5*.62 if v > .375 else 1-(.375-v)*.5)
            p.y += belly*fill
            p.z += .35*sin(pi*u)*(1-v)**3          # foot cut in an arch
            p.x += .25*sin(pi*v)*(u**3)*(1 if peak.x < clew.x else 0)
            line.append(tuple(p))
        grid.append(line)
    cloth(grid, lambda i, j: ('cloth', 'cloth seam')[i % 2])
    rope(*grid[-1], r=.024)
    rope(*[line[0] for line in grid], r=.024)
    rope(*[line[-1] for line in grid], r=.024)
    return grid


def flag(p, length, height, heading):
    """Red, white and blue, streaming from the staff at p."""
    n = 7
    for k, colour in enumerate(('flag red', 'flag white', 'flag blue')):
        loops = []
        for i in range(n+1):
            u = i/n
            wave = .13*length*sin(u*7)*u**.6
            x = p[0]+length*u*cos(heading)-wave*sin(heading)
            y = p[1]+length*u*sin(heading)+wave*cos(heading)
            z = p[2]-.16*length*u**1.5
            loops.append([(x, y, z-height*k/3), (x, y, z-height*(k+1)/3)])
        cloth(loops, colour)


def flags(heading):
    flag((MAST_X, 0, TRUCK-.1), 1.7, .95, heading)
    foot = (SHIP.stern(1)-.1, .16, rail_height(-8.2)-.2)
    top = (foot[0]-.75, .16, foot[2]+3.1)
    rod('spar', foot, top, .045, .03, 6)
    flag(mix(foot, top, .985), 1.15, .66, heading)


def leeboard(side, drop):
    """Hung from the rail abreast of the mast; drop: angle of the board below level."""
    length = 4.7
    pivot = SHIP.side(MAST_X-1.0, .97, .2)
    y = max(SHIP.side(x, t, .15)[1] for x in (2.3, 1, 0, -1) for t in (.75, 1))
    outline = [(-.22, -.16), (-.22, .16), (0, .3), (1.4, .42), (3, .6), (3.9, .7)]
    outline += [(3.9+.8*sin(pi*i/6), .7*cos(pi*i/6)-.04*i/6) for i in range(1, 6)]
    outline += [(3.9, -.74), (3, -.66), (1.4, -.48), (0, -.32)]

    def place(u, v, w):
        return (pivot[0]-u*cos(drop)-v*sin(drop), side*(y+w), pivot[2]-.1-u*sin(drop)+v*cos(drop))
    slab('oak dark', outline, .08, place)
    for u, h in ((.5, .33), (2.1, .48), (3.7, .66)):
        slab('iron', [(u-.04, -h), (u+.04, -h), (u+.04, h), (u-.04, h)], .12, place)
    rod('iron', (pivot[0], side*(y-.25), pivot[2]-.1), (pivot[0], side*(y+.09), pivot[2]-.1), .07, sides=6)
    end = SHIP.side(-3.6, 1, .1)
    rope(place(length-.5, .45, 0), (end[0], end[1]*side, end[2]))


def anchor(side):
    """Hung from the bow, stock upright."""
    a = Vector(SHIP.place(SHIP.side(7.3, .98, .24), side))
    b = Vector(SHIP.place(SHIP.side(6.0, .56, .3), side))
    rod('iron', a, b, .045, sides=6)
    d = (b-a).normalized()
    across = d.cross(Vector((0, side, 0))).normalized()
    beam('oak dark', a+d*.15-across*.62, a+d*.15+across*.62, .11, .13)
    for k in (-1, 1):
        elbow = b-d*.12+across*.3*k
        tip = b-d*.45+across*.52*k
        rod('iron', b, elbow, .045, .04, 5)
        rod('iron', elbow, tip, .06, .02, 5)
    rope(a, SHIP.place(SHIP.side(7.1), side))


def bow_timbers(side):
    """Upright rubbing timbers on the bow."""
    for x in (4.6, 5.4, 6.15, 6.8, 7.35):
        rod('wale', SHIP.place(SHIP.side(x, 1.01, .13), side), SHIP.place(SHIP.side(x, .5, .13), side), .065, sides=6)


# ------------------------------------------------------------------- ships
def under_sail():
    begin('ship')
    smalschip()
    swing = radians(11)
    foot, peak, stay = spars(swing)
    z = deck_height(MAST_X)
    clew = (MAST_X-8.0*cos(swing*1.4), 8.0*sin(swing*1.4), 2.75)
    # the sail lies to leeward of the sprit
    main = sail([(MAST_X-.2, .1, z+1.0), (MAST_X-.2, .1, HOUNDS-.7), peak+Vector((.12, .16, -.25)), clew], 11, 8, .85)
    sheet = SHIP.side(-6.9)
    block(clew)
    rope(clew, sheet)
    rope(clew, (sheet[0]+.3, .4, sheet[2]-.05))
    # hoops of the luff
    for i in range(1, 9):
        p = mix(main[0][0], main[0][-1], i/9)
        rod('rope', (MAST_X, 0, p[2]-.03), (MAST_X, 0, p[2]+.03), .2)
    clew = (MAST_X-.55, 1.15, z+1.35)
    head = stay[0].lerp(stay[1], .1)
    sail([stay[1]+Vector((-.25, 0, .45)), head, head+Vector((-.1, .03, -.1)), clew], 6, 8, .45)
    rope(clew, SHIP.side(MAST_X-1.6))
    leeboard(1, radians(27))
    leeboard(-1, radians(-3))
    anchor(-1)
    flags(radians(163))


def at_rest():
    begin('boat')
    smalschip()
    foot, peak, stay = spars(radians(2))
    # sail lowered and rolled up along the hatches
    loops = []
    n = 14
    for i in range(n+1):
        u = i/n
        x = MAST_X-.35-u*7.0
        z = deck_height(min(x, HATCH[0]))+.98+.3*(1-u)**3+.03*sin(i*2.3)
        r = (.3-.1*u)*(1 if 0 < i < n else .45)*(1+.1*sin(i*1.9))
        loops.append([(x, .32+.05*sin(i*1.3)+1.25*r*cos(2*pi*k/8), z+r*sin(2*pi*k/8)*.8-.06) for k in range(8)])
    loft(loops, lambda i, j: ('cloth', 'cloth seam')[(i//2+j//3) % 2])
    for i in (3, 6, 9, 12):
        loft([[(p[0]+d, .32+(p[1]-.32)*1.06, p[2]+.004) for p in loops[i]] for d in (-.03, .03)], 'rope')
    # staysail bundled at the foot of the stay
    low, high = stay[1].lerp(stay[0], .05), stay[1].lerp(stay[0], .4)
    loft([ring(low.lerp(high, k), high-low, r, 7) for k, r in ((0, .1), (.15, .3), (.4, .24), (.75, .13), (1, .05))],
         lambda i, j: ('cloth', 'cloth seam')[j % 2])
    rope(high, (MAST_X, 0, HOUNDS-.3))
    # brails hanging in a loop between sprit and mast
    a, b = foot.lerp(peak, .66), Vector((MAST_X-.1, .1, 3.4))
    line = []
    for i in range(8):
        p = a.lerp(b, i/7)
        p.x -= 1.5*sin(pi*i/7)
        p.z -= 2.1*sin(pi*i/7)
        line.append(tuple(p))
    rope(*line)
    for side in (1, -1):
        leeboard(side, radians(-3))
        bow_timbers(side)
    anchor(-1)
    rope((LENGTH/2+.2, 0, 2.1), (LENGTH/2+3.6, -.5, -.3), r=.035)            # anchor cable
    flags(radians(176))
    rowing_boat((1.2, 3.72))


def rowing_boat(at):
    def rail(x):
        return .5+.34*(abs(x)/2.7)**2.2
    boat = Hull(stern=lambda t: -(1.95+.65*t), stem=lambda t: 1.8+1.0*t, half=.74, flat=.5, bottom=-.18,
                rail=rail, fullness={True: ((1.9, 1.1), (2.6, 1.35)), False: ((2, 1.1), (3, 1.6))}, at=at)
    S = stations(8)
    build_hull(boat, S, [0, .15, .35, .57, .78, 1], lambda j: 'tar' if j < 2 else ('oak', 'oak dark')[j % 2],
               lambda s, x: min(rail(x)-.02, .09+.5*max(0, abs(s)-.72)), .05, 3)
    for side in (1, -1):
        band(boat, S, .9, 1.04, .035, 'wale', side)
    x, y = at
    for dx in (-1.35, -.3, 1.25):
        half = boat.side(dx, .6)[1]-.09
        beam('oak', (x+dx, y-half, .36), (x+dx, y+half, .36), .22, .05)
    for dx, dy in ((.35, -.2), (.75, .22)):                                    # barrels
        loft([ring((x+dx, y+dy, .09+h), (0, 0, 1), r, 10) for h, r in
              ((0, .19), (.18, .235), (.42, .235), (.6, .19))],
             lambda i, j: 'iron' if i == 3 else 'hatch')
    for dy in (-.36, .4):                                                     # oars
        rod('spar', (x-1.9, y+dy, .47), (x+1.0, y+dy*.75, .42), .028, sides=5)
    rope((x+2.75, y, .8), SHIP.side(5.2))


# ------------------------------------------------------------------- write
def write():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    root = bpy.data.objects.new(asset, None)
    scene.collection.objects.link(root)
    mesh = bpy.data.meshes.new(f'{asset} mesh')
    mesh.from_pydata(vertices, [], [f for f, _ in faces])
    used = [m for m in PALETTE if any(m == name for _, name in faces)]
    for name in used:
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = [(c/255)**2.2 for c in bytes.fromhex(PALETTE[name])]+[1]
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = mat.diffuse_color
        shader.inputs['Roughness'].default_value = .88
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index', [used.index(name) for _, name in faces])
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=radians(48))
    obj = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = root
    triangles = sum(len(f)-2 for f, _ in faces)
    xs, ys, zs = zip(*vertices)
    print(f'{asset}: {triangles} triangles, x {min(xs):.2f}..{max(xs):.2f}, '
          f'y {min(ys):.2f}..{max(ys):.2f}, z {min(zs):.2f}..{max(zs):.2f}')
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / f'{asset}.blend'), compress=True)


for build in (under_sail, at_rest):
    build()
    write()
