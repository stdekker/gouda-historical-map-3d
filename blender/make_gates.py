"""The city gates of Gouda c.1650. Metres, Z up, origin at street level in the
middle of the footprint, +X towards the field (outside the city).

Run blender/run.sh blender/make_gates.py blender/assets/ [--force] [gate ...]
then blender/run.sh blender/update_assets.py gate_kleiweg ... ijsseltoren

Main source: C.J.W. Akkerman, 'De verdedigingswerken', in W. Denslagen, Gouda
(2001), pp. 83-97, cited below as D. Massing and roofs follow Blaeu's plan (1649).
Heights are estimated from later prints unless stated. See docs/guide.md for
what is documented, estimated and conjectural for each gate.

Masonry runs FOOT metres below the street so that nothing floats beside the
moat or on a slope.
"""
import sys
from math import cos, sin, pi, sqrt
from pathlib import Path

import bpy
import bmesh

args = sys.argv[sys.argv.index('--') + 1:]
outdir = Path(args[0])
wanted = [a for a in args[1:] if not a.startswith('--')]

FOOT = 2.5
SKIN = .035                     # courses and windows in front of the brickwork
LIMIT = 3000                    # triangles per model
palette = {'brick': '9c5a3c', 'old brick': '844735', 'stone': 'c3b79f', 'ashlar': 'a3957a', 'slate': '46525c',
           'glass': '2f383d', 'oak': '6f5439', 'timber': '4a3c30', 'iron': '26282b',
           'cobble': '9a8f80', 'gilt': 'c79a45', 'red': '8f2f26', 'dark': '2a2320'}


# ---------------------------------------------------------------- geometry
def loft(mat, rings):
    """Closed solid through rings with equal numbers of points."""
    vertices, faces = solids.setdefault(mat, ([], []))
    k, n = len(vertices), len(rings[0])
    for ring in rings:
        vertices.extend(ring)
    faces.append(list(range(k, k+n)))
    faces.append(list(range(k+n*(len(rings)-1), k+n*len(rings))))
    for r in range(len(rings)-1):
        for i in range(n):
            a, b = k+r*n+i, k+r*n+(i+1) % n
            faces.append((a, b, b+n, a+n))


def prism(mat, outline, z0, z1):
    loft(mat, [[(x, y, z) for x, y in outline] for z in (z0, z1)])


def box(mat, x0, x1, y0, y1, z0, z1):
    prism(mat, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1)


def across(mat, outline, x0, x1):
    """Extrude a (y, z) profile along the road."""
    loft(mat, [[(x, y, z) for y, z in outline] for x in (x0, x1)])


def along(mat, outline, y0, y1):
    """Extrude an (x, z) profile across the road."""
    loft(mat, [[(x, y, z) for x, z in outline] for y in (y0, y1)])


def lathe(mat, x, y, profile, sides=8, turn=pi/8):
    """Turned shape from (radius, height) pairs; radius is to the corners."""
    loft(mat, [[(x+r*cos(turn+2*pi*i/sides), y+r*sin(turn+2*pi*i/sides), z)
                for i in range(sides)] for r, z in profile])


def rod(mat, a, b, r, sides=4):
    d = [q-p for p, q in zip(a, b)]
    size = sqrt(sum(v*v for v in d))
    d = [v/size for v in d]
    e = (0, 0, 1) if abs(d[2]) < .9 else (1, 0, 0)
    u = [d[1]*e[2]-d[2]*e[1], d[2]*e[0]-d[0]*e[2], d[0]*e[1]-d[1]*e[0]]
    size = sqrt(sum(v*v for v in u))
    u = [v/size for v in u]
    w = [d[1]*u[2]-d[2]*u[1], d[2]*u[0]-d[0]*u[2], d[0]*u[1]-d[1]*u[0]]
    loft(mat, [[tuple(p[k]+r*(cos(t)*u[k]+sin(t)*w[k]) for k in range(3))
                for t in [pi/4+2*pi*i/sides for i in range(sides)]] for p in (a, b)])


class Face:
    """An upright wall face: u runs to the right as seen from outside."""
    def __init__(self, x, y, angle):
        self.x, self.y, self.angle = x, y, angle

    def flat(self, mat, outline, depth=SKIN):
        c, s = cos(self.angle), sin(self.angle)
        area = sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(outline, outline[1:]+outline[:1]))
        if area < 0:
            outline = outline[::-1]
        vertices, faces = flats.setdefault(mat, ([], []))
        k = len(vertices)
        vertices.extend((self.x+c*depth-s*u, self.y+s*depth+c*u, z) for u, z in outline)
        faces.append(tuple(range(k, k+len(outline))))

    def rect(self, mat, u0, u1, z0, z1, depth=SKIN):
        self.flat(mat, [(u0, z0), (u1, z0), (u1, z1), (u0, z1)], depth)


def ends(x0, x1):
    """City face and field face."""
    return Face(x0, 0, pi), Face(x1, 0, 0)


def arch(half, spring, rise, n=10):
    """Points of an arch from right to left."""
    return [(half*cos(pi*i/n), spring+rise*sin(pi*i/n)) for i in range(n+1)]


def gap(opening, z):
    """Half the width of a passage at height z."""
    half, spring, rise = opening
    if z <= spring:
        return half
    return half*sqrt(max(0, 1-((z-spring)/rise)**2)) if z < spring+rise else 0


# ---------------------------------------------------------------- building parts
def gatehouse(x0, x1, half, height, opening, mat='brick'):
    """Block with a vaulted road through it."""
    w = opening[0]
    across(mat, [(-half, -FOOT), (-w, -FOOT)]+arch(*opening)[::-1]
           + [(w, -FOOT), (half, -FOOT), (half, height), (-half, height)], x0, x1)
    box('brick', x0+.02, x1-.02, -w, w, -FOOT, -.02)
    box('cobble', x0+.02, x1-.02, -w, w, -.02, .05)


def ramp(x, out, half):
    """Paving that meets lower ground outside a passage."""
    along('cobble', [(x, .05), (x+out*3, -.6), (x+out*3, -FOOT), (x, -FOOT)], -half, half)


def courses(x0, x1, half, zs, opening=None, h=.17, sides=(1, 1, 1, 1)):
    """Sandstone courses (speklagen) round a block: city, field, +Y, -Y."""
    faces = [(f, half) for f in ends(x0, x1)]
    faces += [(Face((x0+x1)/2, s*half, s*pi/2), (x1-x0)/2) for s in (1, -1)]
    for i, (face, wide) in enumerate(faces):
        if not sides[i]:
            continue
        for z in zs:
            hole = gap(opening, z) if opening and i < 2 else 0
            if hole:
                hole = max(hole, gap(opening, z+h))+.32
                face.rect('stone', -wide, -hole, z, z+h)
                face.rect('stone', hole, wide, z, z+h)
            else:
                face.rect('stone', -wide, wide, z, z+h)


def arch_ring(face, opening, width=.34, n=11, depth=.055):
    """Alternating stone and rubbed brick round an arch, on stone jambs."""
    half, spring, rise = opening
    inner = arch(half, spring, rise, n)
    outer = arch(half+width, spring, rise+width, n)
    for i in range(n):
        face.flat('stone' if i % 2 == 0 else 'old brick',
                  [inner[i], outer[i], outer[i+1], inner[i+1]], depth)
    for s in (-1, 1):
        face.rect('stone', *sorted((s*half, s*(half+width))), 0, spring, depth)


def leaves(x, opening, swing=1):
    """Oak gate leaves standing open against the walls of the passage."""
    half, spring, _ = opening
    for s in (-1, 1):
        box('oak', *sorted((x, x-swing*(half-.12))), *sorted((s*(half-.03), s*(half-.14))),
            .08, spring+.25)
        for z in (.6, spring-.4):
            box('iron', *sorted((x, x-swing*(half-.3))), *sorted((s*(half-.14), s*(half-.16))),
                z, z+.1)


def window(face, u, z, w, h, shutters=False, cross=True):
    """Stone cross window with leaded glass."""
    face.rect('stone', u-w/2-.13, u+w/2+.13, z-.13, z+h+.15, .04)
    face.rect('glass', u-w/2, u+w/2, z, z+h, .06)
    if cross:
        face.rect('stone', u-.05, u+.05, z, z+h, .075)
        face.rect('stone', u-w/2, u+w/2, z+h*.56, z+h*.56+.09, .078)
    if shutters:
        for s in (-1, 1):
            a = u+s*(w/2+.13)
            face.rect('red', *sorted((a, a+s*w*.5)), z, z+h*.56, .08)


def light(face, u, z, w=.42, h=.95):
    """Small round-headed window."""
    face.flat('stone', [(u-w/2-.1, z-.1), (u+w/2+.1, z-.1)]
              + [(u+a, b) for a, b in arch(w/2+.1, z+h-w/2, w/2+.1, 6)], .04)
    face.flat('glass', [(u-w/2, z), (u+w/2, z)]
              + [(u+a, b) for a, b in arch(w/2, z+h-w/2, w/2, 6)], .06)


def slit(face, u, z, h=.85):
    face.rect('stone', u-.16, u+.16, z-.12, z+h+.12, .04)
    face.rect('dark', u-.055, u+.055, z, z+h, .055)


def octagon(x, y, width):
    """Faces of an octagonal tower, `width` across the flats."""
    return [Face(x+width/2*cos(i*pi/4), y+width/2*sin(i*pi/4), i*pi/4) for i in range(8)]


def tower(x, y, width, height, spire, zs=(), slits=(), facing=1, cornice=True):
    """Octagonal corner tower with stone courses and a flared slate spire."""
    r = width/2/cos(pi/8)
    side = width/2*(sqrt(2)-1)
    lathe('brick', x, y, [(r, -FOOT), (r, height)])
    faces = octagon(x, y, width)
    for z in zs:
        for face in faces:
            face.rect('stone', -side, side, z, z+.17)
    # slits on the outer sides only
    for z, i in slits:
        slit(faces[(i if facing > 0 else -i) % 8], 0, z)
    if cornice:
        lathe('stone', x, y, [(r+.04, height-.3), (r+.2, height-.05), (r+.2, height+.06)])
    if spire:
        needle(x, y, r+.3, height+.06, spire)


def needle(x, y, r, z, top, vane=True):
    """Flared spire up to `top`, with a ball and a weather vane."""
    h = top-z
    lathe('slate', x, y, [(r, z), (r*.72, z+h*.12), (r*.42, z+h*.34), (r*.22, z+h*.64), (.045, top)])
    lathe('gilt', x, y, [(.03, top-.22), (.15, top-.08), (.15, top+.06), (.03, top+.2)], 6)
    if vane:
        rod('iron', (x, y, top), (x, y, top+1.35), .025)
        for angle in (0, pi):
            Face(x, y, angle).flat('gilt', [(.02, top+.95), (.55, top+1), (.55, top+1.22), (.02, top+1.28)]
                                   if angle == 0 else
                                   [(-.02, top+.95), (-.55, top+1), (-.55, top+1.22), (-.02, top+1.28)], .004)


def battlements(x0, y0, x1, y1, z, thick=.45, h=.75, block=.8, mat='brick'):
    """Merlons with stone caps along a line."""
    length = sqrt((x1-x0)**2+(y1-y0)**2)
    ux, uy = (x1-x0)/length, (y1-y0)/length
    n = max(1, round((length-block)/(block*1.8)))
    for i in range(n+1):
        t = block/2+(length-block)*i/n
        cx, cy = x0+ux*t, y0+uy*t
        for m, grow, a, b in ((mat, 0, z, z+h), ('stone', .05, z+h, z+h+.1)):
            p, q = block/2+grow, thick/2+grow
            prism(m, [(cx+s*p*ux-t2*q*uy, cy+s*p*uy+t2*q*ux)
                      for s, t2 in ((-1, -1), (1, -1), (1, 1), (-1, 1))], a, b)


def stepped(place, half, eave, ridge, steps, thick=.42):
    """Stepped gable; place maps its own (u, z) and depth d onto the building."""
    rise = (ridge+.55-eave)/(steps+.5)
    run = (half-.42)/steps
    right = [(half, eave)]
    for k in range(steps):
        right += [(half-k*run, eave+(k+1)*rise-.25), (half-(k+1)*run, eave+(k+1)*rise-.25)]
    right.append((.42, ridge+.9))
    outline = right+[(-u, z) for u, z in reversed(right)]
    loft('brick', [[place(u, z, d) for u, z in outline] for d in (0, thick)])
    caps = [(half-(k+1)*run, half-k*run, eave+(k+1)*rise-.25) for k in range(steps)]
    caps = caps+[(-b, -a, z) for a, b, z in caps]+[(-.42, .42, ridge+.9)]
    for a, b, z in caps:
        loft('stone', [[place(u, w, d) for u, w in ((a-.05, z), (b+.05, z), (b+.05, z+.13), (a-.05, z+.13))]
                       for d in (-.05, thick+.05)])


def gable_end(x, out):
    """Stepped gable across the road, its outer face at x."""
    return lambda u, z, d: (x-out*d, u, z)


def gable_side(xc, y, out):
    """Stepped gable on a side wall, centred on xc, its outer face at y."""
    return lambda u, z, d: (xc+u, y-out*d, z)


def saddle(x0, x1, half, eave, ridge, over=.25):
    """Roof with its ridge along the road."""
    drop = (ridge-eave)*over/half
    across('slate', [(-half-over, eave-drop), (half+over, eave-drop), (.05, ridge), (-.05, ridge)], x0, x1)


def cross_roof(xc, y0, y1, half, eave, ridge):
    """Roof with its ridge across the road."""
    along('slate', [(xc-half, eave), (xc+half, eave), (xc+.05, ridge), (xc-.05, ridge)],
          *sorted((y0, y1)))


def hipped(x0, x1, half, eave, top, ridge=.1, over=.35, flare=.16):
    """Four-sided roof with a slight kick at the eaves; ridge = its half length."""
    xc, hx = (x0+x1)/2, (x1-x0)/2
    def ring(a, b, z):
        return [(xc-a, -b, z), (xc+a, -b, z), (xc+a, b, z), (xc-a, b, z)]
    k = .8
    loft('slate', [ring(hx+over, half+over, eave), ring(hx*k+ridge*(1-k), half*k, eave+(top-eave)*flare),
                   ring(ridge, .06, top)])


def eaves(x0, x1, half, z, out=.2):
    box('stone', x0-out, x1+out, -half-out, half+out, z-.22, z+.02)


def chimney(x, y, z0, z1, w=.6):
    box('brick', x-w/2, x+w/2, y-w*.7, y+w*.7, z0, z1)
    box('stone', x-w/2-.07, x+w/2+.07, y-w*.7-.07, y+w*.7+.07, z1, z1+.12)


def shield(face, u, z, size=.8):
    """City arms: a pale between six stars, reduced to its colours."""
    def shape(s, dz=0):
        return [(u-s/2, z+dz+s*.45), (u-s/2, z+dz+s*1.1), (u+s/2, z+dz+s*1.1), (u+s/2, z+dz+s*.45), (u, z+dz)]
    face.flat('stone', shape(size*1.25, -size*.13), .07)
    face.flat('red', shape(size), .09)
    face.rect('stone', u-size*.13, u+size*.13, z+size*.16, z+size*1.1, .1)


def statue(x, y, z, h, mat='stone'):
    """Standing figure on a small base."""
    lathe(mat, x, y, [(h*.17, z), (h*.17, z+h*.07), (h*.12, z+h*.1), (h*.14, z+h*.5), (h*.19, z+h*.74),
                      (h*.06, z+h*.82), (h*.085, z+h*.87), (h*.085, z+h*.95), (h*.03, z+h)], 6, 0)


def niche(face, u, z, w, h):
    face.flat('stone', [(u-w/2-.18, z-.15), (u+w/2+.18, z-.15)]
              + [(u+a, b) for a, b in arch(w/2+.18, z+h-w/2, w/2+.18, 8)], .05)
    face.flat('dark', [(u-w/2, z), (u+w/2, z)]
              + [(u+a, b) for a, b in arch(w/2, z+h-w/2, w/2, 8)], .065)
    # sill that carries the figure
    a, c, s = .3, cos(face.angle), sin(face.angle)
    prism('stone', [(face.x+c*d-s*v, face.y+s*d+c*v) for d, v in
                    ((0, u-w/2-.1), (a, u-w/2-.1), (a, u+w/2+.1), (0, u+w/2+.1))], z-.2, z)


def lion(x, y, z, look):
    """Seated lion with a shield, for a gable shoulder."""
    box('stone', x-.28, x+.28, y-.28, y+.28, z, z+.28)
    lathe('stone', x, y, [(.24, z+.28), (.27, z+.5), (.19, z+.85), (.24, z+1), (.22, z+1.2), (.08, z+1.32)], 6, 0)
    box('stone', *sorted((x+look*.18, x+look*.27)), y-.2, y+.2, z+.3, z+.8)


def drawbridge(x, half, length, height=4.4):
    """Raising beams in slots over the arch, chains, and the deck they lift."""
    box('timber', x-.1, x+length, -half, half, -.14, .06)
    for i in range(int(length/.45)):                    # plank joints
        box('oak', x+.06+i*.45, x+.44+i*.45, -half+.04, half-.04, .06, .085)
    for s in (-1, 1):
        y = s*(half-.18)
        rod('timber', (x-.6, y, height), (x+length-.15, y, height+1.35), .13)
        rod('iron', (x+length-.25, y, height+1.3), (x+length-.25, y, .06), .025)
        box('timber', x, x+.26, *sorted((y-.13, y+.13)), 0, height+.05)
        rod('oak', (x+.2, s*half, .95), (x+length, s*half, .95), .045)
        rod('oak', (x+.2, s*half, .5), (x+length, s*half, .5), .035)
        for i in range(1, 4):
            t = x+length*i/3
            box('oak', t-.12, t, *sorted((s*half-.05, s*half+.05)), 0, .98)
    box('timber', x+.02, x+.24, -half, half, height-.12, height+.12)


# ---------------------------------------------------------------- the gates
def gate_kleiweg():
    """Built 1601. Building 12 x 9 m, towers 2.9 m, passage 3 m (cadastral plan of
    1828, D p. 87). Blaeu gives a saddle roof with two stepped gables; the hipped
    roof of the 19th-century prints came later. Joshua, 1572, stood in the niche."""
    X, W, H, R = 6, 4.5, 8.1, 13.3
    road = (1.5, 2.5, 1.45)
    bands = [.75+i*.95 for i in range(8)]
    gatehouse(-X, X, W, H, road)
    courses(-X, X, W, bands, road)
    eaves(-X, X, W, H, .12)
    saddle(-X+.42, X-.42, W, H, R)
    city, field = ends(-X, X)
    for x, out in ((-X, -1), (X, 1)):
        stepped(gable_end(x, out), W-1.05, H, R, 6)
        for s in (-1, 1):                               # brick behind the steps
            tower(out*5.55, s*4.05, 2.9, 8.7, 17.2, bands, [(1.6, 0), (5.2, 0)] if out > 0 else [(5.2, 4)], s)
    for face in (city, field):
        arch_ring(face, road)
        window(face, 0, H+1.1, .9, 1.25)
        light(face, 0, H+3.3, .4, .8)
    # city side: Blaeu draws a row of three windows over the arch
    for u in (-1.75, 0, 1.75):
        window(city, u, 5.35, .85, 1.35)
    # field side: Joshua between two windows, over the slots of the bridge beams
    niche(field, 0, 5.3, .8, 1.75)
    statue(X+.16, 0, 5.3, 1.45)
    for u in (-1.75, 1.75):
        window(field, u, 5.4, .75, 1.3)
    for s in (-1, 1):
        side = Face(0, s*W, s*pi/2)
        for u in (-1.6, 1.6):
            light(side, u, 6, .6, 1.2)
        for u in (-2.4, 0, 2.4):
            slit(side, u, 2.9, .7)
    leaves(X-.3, road)
    chimney(-1.5, 2.2, R-3.6, R+.5)
    drawbridge(X+.05, 1.75, 4.6)
    ramp(-X, -1, 1.5)


def gate_tiendeweg():
    """Complex 21 m long (cadastral plan of 1828, D p. 89). The drawing of c.1850
    gives the eastern part: 10.5 x 10.5 m, 16.8 m high, passage 4.5 m; field towers
    4.8-5 m across and 21 m high; two turrets of 2 m, 9.5 m high. Towers that size
    fit beside a 4.5 m passage only if they stand proud of the walls, as the prints
    show. Blaeu: gatehouse with stepped gables to the west and south, a four-sided
    roof over the middle and pointed spires (the onion tops came later)."""
    W, M = 5.25, .1
    road = (2.25, 2.35, 2)
    bands = [.8+i*1.2 for i in range(8)]
    # city gatehouse
    H, R = 9.9, 15.6
    gatehouse(-10.5, M, W, H, road)
    courses(-10.5, M, W, bands, road, sides=(1, 0, 1, 1))
    saddle(-10.1, M, W, H, R)
    stepped(gable_end(-10.5, -1), W, H, R, 8)
    xc, half, low = -4.9, 3.1, 13.9
    cross_roof(xc, -W+.35, 0, half, H-.2, low)
    stepped(gable_side(xc, -W, -1), half, H, low, 6)
    # covered middle and the field towers
    gatehouse(M, 9.2, W, 10.6, road)
    courses(M, 9.2, W, bands, road, sides=(0, 1, 1, 1))
    eaves(M+.3, 9.2, W, 10.6, .15)
    hipped(M, 9.2, W, 10.6, 16.8, 1.5)
    for x in (3.2, 6.1):
        rod('iron', (x, 0, 16.6), (x, 0, 18), .03)
        lathe('gilt', x, 0, [(.03, 17.1), (.14, 17.25), (.03, 17.4)], 6)
    city, field = Face(-10.5, 0, pi), Face(9.2, 0, 0)
    for s in (-1, 1):
        tower(8.05, s*4.6, 4.9, 13.4, 21, [.8+i*1.2 for i in range(11)],
              [(2.6, 0), (6.2, 0), (6.2, 1), (4.4, 2)], s)
        for i in range(8):                              # windows of the guard room
            if i in (0, 1, 2, 7):
                window(octagon(8.05, s*4.6, 4.9)[(i*s) % 8], 0, 11.6, .5, .85, cross=False)
        tower(M, s*W, 2, 7.6, 9.5, bands[:6], facing=s)
        side = Face(5, s*W, s*pi/2)
        for u in (-1.8, .2):
            window(side, u*s, 7.6, .8, 1.2)
            slit(side, u*s, 4.2)
        side = Face(xc, s*W, s*pi/2)
        for u in (-1.5, 1.5):
            window(side, u, 6.3, .85, 1.35)
            slit(side, u, 3)
    window(Face(xc, -W, -pi/2), 0, H+.6, .9, 1.2)
    arch_ring(city, road)
    arch_ring(field, road)
    for u in (-3.2, -1.1, 1.1, 3.2):
        window(city, u, 6, .85, 1.45)
    for u in (-1.2, 1.2):
        window(city, u, H+.9, .8, 1.25)
    light(city, 0, H+3.4, .5, .9)
    # Samson replaced the Virgin over the entrance
    niche(field, 0, 5.9, .9, 1.9)
    statue(9.36, 0, 5.9, 1.6)
    leaves(8.9, road)
    chimney(-8.6, 2.6, 12, 16.6)
    ramp(-10.5, -1, 2.25)
    ramp(9.2, 1, 2.25)


def gate_potters():
    """Rebuilt 1618 as gate and prison. 15 x 8 m in 1828, after the field towers had
    gone (D p. 96). Blaeu: a square city block with a hipped roof, a lower middle
    part with a stepped gable to the south (+Y in the scene) and two slim field
    towers. Paul van Liender still drew the towers and their spires in 1751."""
    W = 4
    road = (1.5, 2.4, 1.45)
    bands = [.8+i*1.15 for i in range(8)]
    gatehouse(-8.2, -.4, W, 10, road)
    courses(-8.2, -.4, W, bands, road, sides=(1, 0, 1, 1))
    eaves(-8.2, -.4, W, 10, .15)
    hipped(-8.2, -.4, W, 10, 14.2, 2.1)
    for x in (-6.4, -2.2):
        rod('iron', (x, 0, 14), (x, 0, 15.6), .03)
        Face(x, 0, pi/2).rect('gilt', .02, .5, 15.1, 15.4, .01)
        Face(x, 0, -pi/2).rect('gilt', -.5, -.02, 15.1, 15.4, .01)
    gatehouse(-.4, 6.8, W, 7.2, road)
    courses(-.4, 6.8, W, bands[:6], road, sides=(0, 1, 1, 1))
    saddle(-.45, 6.7, W, 7.2, 11.4)
    # field front closing the roof between the towers
    across('brick', [(-W, 7.2), (W, 7.2), (.35, 11.6), (-.35, 11.6)], 6.45, 6.8)
    xc = 2.7
    cross_roof(xc, 0, W-.35, 2.5, 7.1, 10.6)
    stepped(gable_side(xc, W, 1), 2.5, 7.2, 10.6, 5)
    city, field = Face(-8.2, 0, pi), Face(6.8, 0, 0)
    for s in (-1, 1):
        tower(6.85, s*3.5, 2.6, 9.6, 16.2, [.8+i*1.15 for i in range(8)], [(2.2, 0), (6.6, 0), (4.4, 2)], s)
        side = Face(-4.3, s*W, s*pi/2)
        for u in (-1.8, 1.8):                           # barred cells
            window(side, u, 7.3, .8, 1.25)
            window(side, u, 4.6, .7, .95, cross=False)
        side = Face(xc, s*W, s*pi/2)
        for u in (-1.2, 1.2):
            window(side, u, 5, .7, 1.1)
    south = Face(xc, W, pi/2)
    window(south, 0, 7.9, .8, 1.1)
    arch_ring(city, road)
    arch_ring(field, road)
    for u in (-2.4, 0, 2.4):
        window(city, u, 7.3, .85, 1.35)
    for u in (-2.2, 2.2):
        window(city, u, 4.7, .75, 1.1)
    # sundial, renewed in 1618
    city.rect('stone', -.7, .7, 4.6, 6, .06)
    city.rect('gilt', -.55, .55, 4.75, 5.85, .08)
    rod('iron', (-8.27, 0, 5.6), (-8.65, 0, 5.15), .025)
    shield(field, 0, 5.2, .95)
    window(field, 0, 7.9, .85, 1.2)
    light(field, 0, 9.8, .4, .8)
    leaves(6.5, road)
    chimney(-7.2, -2.2, 11, 15)
    drawbridge(6.85, 1.75, 4.6)
    ramp(-8.2, -1, 1.5)


def gate_dijk():
    """Footings excavated in 1991 (D pp. 92-93): main building 8.75 m wide and 8 m
    long, passage 3 m, two walls of 8 m to field towers of 3.9 m, faced in stone and
    round on the field side, flat behind. Eaves and roof scaled from the elevation of
    c.1840 at that width. Its columned front dates from c.1738 and is left out."""
    W, X0, X1, H = 4.375, -9.95, -1.95, 8.6
    road = (1.5, 1.95, 1.5)
    bands = [.8+i*1.05 for i in range(7)]
    gatehouse(X0, X1, W, H, road)
    courses(X0, X1, W, bands, road)
    eaves(X0, X1, W, H, .3)
    hipped(X0, X1, W, H, 12.9, .5, .45)
    xc = (X0+X1)/2
    # bell turret: a pointed roof in 1585 and on Blaeu, an onion by 1672
    lathe('timber', xc, 0, [(.95, 11.9), (.95, 12.9)])
    for i in range(8):
        a = pi/8+i*pi/4
        rod('timber', (xc+.78*cos(a), .78*sin(a), 12.85), (xc+.78*cos(a), .78*sin(a), 14.1), .075)
    lathe('gilt', xc, 0, [(.42, 13.15), (.3, 13.4), (.22, 13.75), (.06, 13.9)], 8)
    lathe('slate', xc, 0, [(.95, 12.88), (.95, 12.97)])
    needle(xc, 0, 1.05, 14.05, 16.1)
    city, field = ends(X0, X1)
    for face in (city, field):
        arch_ring(face, road)
        for u in (-2.6, 0, 2.6):
            window(face, u, 6.4, .7, 1.05)
    # deep blind arch round the opening on the field side
    big = (2.35, 2.6, 2.35)
    pts, inner = arch(big[0]+.3, big[1], big[2]+.3, 12), arch(*big, 12)
    for i in range(12):
        field.flat('stone' if i % 3 == 0 else 'old brick', [inner[i], pts[i], pts[i+1], inner[i+1]], .05)
    for s in (-1, 1):
        side = Face(xc, s*W, s*pi/2)
        for u in (-2.3, 0, 2.3):
            window(side, u, 6.4, .65, 1)
        slit(side, 0, 3.4)
    leaves(X1-.3, road)
    # forecourt walls
    top = 4.7
    for s in (-1, 1):
        y0, y1 = sorted((s*(W-.95), s*W))
        box('brick', X1, 6.6, y0, y1, -FOOT, top)
        box('stone', X1, 6.4, y0-.05, y1+.05, top-.25, top-.08)
        battlements(X1+.1, (y0+y1)/2, 6.3, (y0+y1)/2, top, .5)
        wall = Face((X1+6.2)/2, s*W, s*pi/2)
        for z in (.8, 2.2, 3.6):
            wall.rect('stone', -4.05, 4.05, z, z+.17)
        for u in (-2, 1):
            slit(wall, u*s, 2.55)
        # towers, round outside and flat behind
        cx, cy, r, back = 8, s*3.55, 1.95, -1.1
        rim = [(cx+q*cos(a), cy+q*sin(a)) for q in (r,) for a in [2*pi*i/20 for i in range(20)]]
        def outline(k):
            pts = [(cx+(x-cx)*k, cy+(y-cy)*k) for x, y in rim]
            return [(max(x, cx+back*k), y) for x, y in pts]
        prism('ashlar', outline(1), -FOOT, 6.6)
        prism('ashlar', outline(1.1), 6.35, 7)
        for z in (2.2, 4.4):
            prism('old brick', outline(1.015), z, z+.22)
        for i in range(-3, 4):
            a = i*pi/5
            mx, my = cx+r*cos(a), cy+r*sin(a)
            c, t = cos(a), sin(a)
            prism('ashlar', [(mx+p*c-q*t, my+p*t+q*c) for p, q in ((-.2, -.38), (.2, -.38), (.2, .38), (-.2, .38))],
                  7, 7.75)
        for a in (0, s*.9):
            slit(Face(cx+(r+.0)*cos(a), cy+r*sin(a), a), 0, 3)
            slit(Face(cx+(r+.0)*cos(a), cy+r*sin(a), a), 0, 5)
    # front wall between the towers, with the outer arch
    outer = (1.45, 2.3, 1.35)
    across('brick', [(-2.4, -FOOT), (-1.45, -FOOT)]+arch(*outer)[::-1]
           + [(1.45, -FOOT), (2.4, -FOOT), (2.4, top), (-2.4, top)], 7.4, 8.3)
    for x, angle in ((7.4, pi), (8.3, 0)):
        arch_ring(Face(x, 0, angle), outer, .3)
    battlements(7.85, -1.9, 7.85, 1.9, top, .5)
    box('brick', X1, 8.3, -W+.95, W-.95, -FOOT, -.02)
    box('cobble', X1, 8.3, -W+.95, W-.95, -.02, .05)
    ramp(8.3, 1, 1.45)
    ramp(X0, -1, 1.5)


def gate_veerstal():
    """About 9 x 8 m, passage 3 m (cadastral plan of 1828, D p. 92). The river front
    of 1624, probably by Gregorius Cool, has the arms, Hercules in a niche, lions on
    the shoulders and swept bands. Two octagonal crenellated towers on the city side.
    Proportions from the prints of Vetter, Verspuy and Borsteegh."""
    X0, X1, W, H, R = -3.3, 4.55, 4, 9.3, 14.3
    road = (1.5, 2.6, 1.45)
    bands = [.8+i*1.1 for i in range(8)]
    gatehouse(X0, X1, W, H, road)
    courses(X0, X1, W, bands, road)
    saddle(X0+.4, X1-.42, W, H, R, .15)
    # swept gable outline, right half
    curve = [(4, H), (4, H+.65), (3.55, H+.65), (3.4, H+1.25), (3.05, H+1.75), (2.45, H+2.1), (2.45, H+2.5),
             (2.15, H+2.65), (1.95, H+3.3), (1.55, H+3.95), (1.05, H+4.35), (1.05, H+4.75), (.8, H+4.85),
             (.62, H+5.6)]
    outline = curve+[(-y, z) for y, z in reversed(curve)]
    for x, out, k in ((X1, 1, 1), (X0, -1, .72)):       # the city gable is smaller
        shape = [(y*k, H+(z-H)*(.93 if k < 1 else 1)) for y, z in outline]
        a, b = sorted((x, x-out*.42))
        across('brick', shape, a, b)
        for (ya, za), (yb, zb) in zip(shape[1:], shape[2:-1]):  # stone bands on the edges
            n = sqrt((yb-ya)**2+(zb-za)**2)
            ny, nz = -(zb-za)/n*.13, (yb-ya)/n*.13
            if ny*ya < 0 and abs(ny) > .02 or nz < 0:
                ny, nz = -ny, -nz
            across('stone', [(ya, za), (yb, zb), (yb+ny, zb+nz), (ya+ny, za+nz)], a-.06, b+.06)
    top = H+5.6
    box('stone', X1-.5, X1+.1, -.75, .75, top-.02, top+.22)
    lion(X1-.2, 0, top+.22, 1)
    for s in (-1, 1):
        lion(X1-.19, s*3.7, H+.7, 1)
    # plain brickwork closing the roof behind the smaller city gable
    across('brick', [(-W, H), (W, H), (.4, R-.1), (-.4, R-.1)], X0+.05, X0+.4)
    city, field = ends(X0, X1)
    # river front: stone portal, frieze dated 1624, arms, Hercules
    arch_ring(field, road, .3, 11, .07)
    for s in (-1, 1):
        box('stone', X1, X1+.24, *sorted((s*1.9, s*2.45)), 0, 4.45)
        box('stone', X1, X1+.32, *sorted((s*1.85, s*2.5)), 0, .4)
    box('stone', X1, X1+.3, -2.6, 2.6, 4.45, 5.05)
    box('stone', X1, X1+.42, -2.75, 2.75, 5.05, 5.2)
    field.flat('stone', [(-1.2, 5.2), (1.2, 5.2), (.75, 6), (.62, 6.9), (-.62, 6.9), (-.75, 6)], .06)
    shield(field, 0, 5.5, .9)
    niche(field, 0, 7.3, .95, 2.1)
    statue(X1+.17, 0, 7.3, 1.75)
    for u in (-2.65, 2.65):
        window(field, u, 6.4, .95, 1.9, True)
    window(field, 0, H+1.25, 1.05, 1.6)
    # city front between the towers
    arch_ring(city, road)
    city.rect('stone', -1.8, 1.8, 4.7, 5.3, .06)
    shield(city, 0, 5.6, .8)
    for u in (-1.2, 1.2):
        window(city, u, 6.2, .7, 1.45)
    light(city, 0, 8, .55, .95)
    light(city, 0, H+1.4, .5, .9)
    for s in (-1, 1):
        cy, d = s*3.45, 2.9
        tower(X0+.1, cy, d, 10.9, None, [.8+i*1.1 for i in range(9)], [(3, 4), (6.3, 4), (4.6, 3)], s)
        r = d/2/cos(pi/8)
        for i in range(8):
            a = pi/8+i*pi/4
            box('brick', X0+.1+(r-.12)*cos(a)-.24, X0+.1+(r-.12)*cos(a)+.24,
                cy+(r-.12)*sin(a)-.24, cy+(r-.12)*sin(a)+.24, 10.9, 11.55)
            box('stone', X0+.1+(r-.12)*cos(a)-.3, X0+.1+(r-.12)*cos(a)+.3,
                cy+(r-.12)*sin(a)-.3, cy+(r-.12)*sin(a)+.3, 11.55, 11.7)
        side = Face(1.6, s*W, s*pi/2)
        for u in (-.9, 1.3):
            window(side, u, 6.4, .8, 1.35)
        slit(side, .2, 3)
    chimney(2.2, -1.6, 11.8, 15)
    leaves(X1-.3, road)
    ramp(X0, -1, 1.5)
    ramp(X1, 1, 1.5)


def gate_tolhuis():
    """7 x 6 m in 1828, renewed 1623 (D p. 91): brick with sandstone courses, a piece
    of which survives in the Tolhuis. Blaeu: a plain gate, saddle roof, stepped gables."""
    X, W, H, R = 3.5, 3, 5.9, 9.3
    road = (1.4, 2.2, 1.35)
    bands = [.7+i*.95 for i in range(6)]
    gatehouse(-X, X, W, H, road)
    courses(-X, X, W, bands, road)
    saddle(-X+.42, X-.42, W, H, R, .2)
    for x, out in ((-X, -1), (X, 1)):
        stepped(gable_end(x, out), W, H, R, 5)
    for face in ends(-X, X):
        arch_ring(face, road)
        for u in (-1.05, 1.05):
            window(face, u, H+.25, .65, 1)
        light(face, 0, H+1.8, .42, .8)
    field = Face(X, 0, 0)
    field.rect('stone', -1.7, 1.7, 4.2, 4.75, .07)      # 'Indien de Heer de stad niet en bewaert'
    field.rect('dark', -1.5, 1.5, 4.4, 4.44, .085)
    field.rect('dark', -1.5, 1.5, 4.54, 4.58, .085)
    shield(field, 0, 4.85, .62)
    for s in (-1, 1):
        side = Face(0, s*W, s*pi/2)
        for u in (-1.5, 1.5):
            window(side, u, 3.7, .7, 1.1)
    leaves(X-.3, road)
    chimney(-1.6, 1.3, 7.2, 10)
    ramp(-X, -1, 1.4)
    ramp(X, 1, 1.4)


def ijsseltoren():
    """Kleine IJsseltoren or Haventoren: square and slender, a relic of the castle, gone
    by 1777 (D p. 91). Size unknown; 5.5 m is an estimate. Hipped roof from Blaeu."""
    A, H = 2.75, 8.8
    box('brick', -A, A, -A, A, -FOOT, H)
    courses(-A, A, A, [.7, 3.4, 6.1])
    eaves(-A, A, A, H, .16)
    hipped(-A, A, A, H, 13.2, .12, .45, .22)
    rod('iron', (0, 0, 13), (0, 0, 14.6), .03)
    lathe('gilt', 0, 0, [(.03, 13.2), (.16, 13.4), (.03, 13.6)], 6)
    for i in range(4):
        face = Face(A*cos(i*pi/2), A*sin(i*pi/2), i*pi/2)
        for u in (-1.1, 1.1):
            window(face, u, 6.6, .65, 1.05)
        if i != 2:
            slit(face, 0, 4.2)
    door = Face(-A, 0, pi)
    door.flat('stone', [(-.75, 0), (.75, 0)]+arch(.75, 1.7, .75, 8), .04)
    door.flat('oak', [(-.52, 0), (.52, 0)]+arch(.52, 1.7, .52, 8), .06)
    window(door, 0, 4.1, .7, 1.1)


# ---------------------------------------------------------------- write
def write(name, build):
    global solids, flats
    solids, flats = {}, {}
    path = outdir / f'{name}.blend'
    if path.exists() and '--force' not in args:
        raise FileExistsError(path)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    root = bpy.data.objects.new(name, None)
    scene.collection.objects.link(root)
    build()
    # Ground level for the baked shading. Two footings stand in open water; the other
    # gates' ramps dip just below the street and would bake black under a ground at 0.
    if name in ('gate_kleiweg', 'gate_potters'):
        root['ao_ground'] = -FOOT
    elif name != 'ijsseltoren':
        root['ao_ground'] = -.65
    triangles, low, high = 0, [9e9]*3, [-9e9]*3
    for kind, parts in (('solid', solids), ('flat', flats)):
        for material, (vertices, faces) in parts.items():
            mesh = bpy.data.meshes.new(f'{name} {kind} {material}')
            mesh.from_pydata(vertices, [], faces)
            if kind == 'solid':                         # flats already face outwards
                bm = bmesh.new()
                bm.from_mesh(mesh)
                bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
                bm.to_mesh(mesh)
                bm.free()
            mat = bpy.data.materials.get(material)
            if mat is None:
                mat = bpy.data.materials.new(material)
                mat.diffuse_color = [(c/255)**2.2 for c in bytes.fromhex(palette[material])]+[1]
                mat.use_nodes = True
                shader = mat.node_tree.nodes.get('Principled BSDF')
                shader.inputs['Base Color'].default_value = mat.diffuse_color
                shader.inputs['Roughness'].default_value = .45 if material == 'gilt' else .88
            mesh.materials.append(mat)
            triangles += sum(len(p.vertices)-2 for p in mesh.polygons)
            for v in vertices:
                low = [min(a, b) for a, b in zip(low, v)]
                high = [max(a, b) for a, b in zip(high, v)]
            obj = bpy.data.objects.new(mesh.name, mesh)
            scene.collection.objects.link(obj)
            obj.parent = root
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
    size = ' x '.join(f'{b-a:.1f}' for a, b in zip(low, high))
    print(f'{name}: {triangles} triangles, {size} m, x {low[0]:.2f}..{high[0]:.2f}, top {high[2]:.1f}')
    if triangles > LIMIT:
        print(f'WARNING {name} is over {LIMIT} triangles')


GATES = [gate_kleiweg, gate_tiendeweg, gate_potters, gate_dijk, gate_veerstal, gate_tolhuis, ijsseltoren]
unknown = set(wanted) - {g.__name__ for g in GATES}
if unknown:
    raise ValueError(f'Unknown: {", ".join(sorted(unknown))}')
for gate in GATES:
    if not wanted or gate.__name__ in wanted:
        write(gate.__name__, gate)
