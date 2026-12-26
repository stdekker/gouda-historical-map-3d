"""Donkere Sluis, Gouda c.1650. Metres, Z up, origin at water level.
Run blender/run.sh blender/make_sluis.py blender/assets/sluis.blend --force
then blender/run.sh blender/update_assets.py sluis.

+X points down the Haven to the IJssel, -X to the Gouwe. The street levels
belong to this site: the +Y bank lies 3.47 m above the water, the -Y bank 3.75 m.

Documented: mitre gates (puntdeuren) in masonry lock heads replaced the lift gate
after 1600; a fixed masonry vault, the Sluisbrug, formed one whole with the lock
(named in the inspection of 1637, drawn by Blaeu); the passage is 4.75 m wide
(present lock; 15 ft 1 in Rijnland = 4.74 m in the survey of 1742).
Estimated: bridge 7.9 m wide along the canal, scaled from the 1:1250 cadastral plan
of 1811-1832. That shows the vault as rebuilt in the 1770s; no earlier width is known.
Leaf 2.61 x 2.80 x 0.20 m, 72.15 degrees of travel, worked by boat hook.
Conjecture: gates on the Haven side of the vault and pointing to the Haven, their
framing and paddles, the working platforms, the stairs, vault height.

The crossing gates (kruisende deuren) date from 1778, when Jan and Arjan Blanken
rebuilt the lock. --crossing adds them beside the older pair; write that version
to another file. The leaves are separate objects that turn about their heel posts.
"""
import sys
from math import cos, sin, tan, pi, radians, sqrt
from pathlib import Path

import bpy
import bmesh

args = sys.argv[sys.argv.index('--') + 1:]
path = Path(args[0])
if path.exists() and '--force' not in args:
    raise FileExistsError(path)
CROSSING = '--crossing' in args

HALF = 4.75 / 2                 # passage
LEAF, LEAF_H, THICK = 2.61, 2.80, .20
TRAVEL = radians(72.15)         # from open, against the wall, to closed
OPENED = 0                      # 0 = closed, 1 = folded into the recesses
PIVOT_Y = LEAF * sin(TRAVEL)    # leaves meet on the centre line
SILL, BED = -1.0, -1.7
PLATFORM = 2.0                  # working level beside the gates
BRIDGE = 7.9                    # deck width along the canal
X1, X2 = -1, 12                 # vault / lock head, Haven end
X0 = X1-BRIDGE                  # Gouwe face
BANK = 7.5                      # half the canal: the scene's own quay walls
GATE_X = 6.2
STREET = {1: 3.47, -1: 3.75}
SPRING, CROWN = 1.4, 3.5

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
root = bpy.data.objects.new('sluis', None)
scene.collection.objects.link(root)
palette = {'brick': '9c5a3c', 'old brick': '844735', 'stone': 'b8b0a0', 'cobble': '9a8f80',
           'oak': '6f5439', 'old oak': '624a33', 'timber': '4a3c30', 'iron': '26282b'}
parts = {}
places = {}


def section(name, x=0, y=0, turn=0):
    global group
    group = name
    places[name] = (x, y, turn)


def solid(mat, bottom, top):
    vertices, faces = parts.setdefault((group, mat), ([], []))
    k, n = len(vertices), len(bottom)
    vertices.extend(bottom + top)
    faces.extend([list(range(k, k+n)), list(range(k+n, k+2*n))])
    for i in range(n):
        a, b = k+i, k+(i+1) % n
        faces.append((a, b, b+n, a+n))


def prism(mat, outline, z0, z1):
    solid(mat, *[[(x, y, z) for x, y in outline] for z in (z0, z1)])


def box(mat, x0, x1, y0, y1, z0, z1):
    prism(mat, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1)


def across(mat, outline, x0, x1):
    """Extrude a (y, z) profile along the canal."""
    solid(mat, *[[(x, y, z) for y, z in outline] for x in (x0, x1)])


def rod(mat, a, b, r, sides=6):
    """Round bar between two points."""
    d = [q-p for p, q in zip(a, b)]
    length = sqrt(sum(v*v for v in d))
    d = [v/length for v in d]
    e = (0, 0, 1) if abs(d[2]) < .9 else (1, 0, 0)
    u = [d[1]*e[2]-d[2]*e[1], d[2]*e[0]-d[0]*e[2], d[0]*e[1]-d[1]*e[0]]
    size = sqrt(sum(v*v for v in u))
    u = [v/size for v in u]
    w = [d[1]*u[2]-d[2]*u[1], d[2]*u[0]-d[0]*u[2], d[0]*u[1]-d[1]*u[0]]
    solid(mat, *[[tuple(p[k]+r*(cos(t)*u[k]+sin(t)*w[k]) for k in range(3))
                  for t in [2*pi*i/sides for i in range(sides)]] for p in (a, b)])


def inset(line, d):
    """Offset an open polyline to its left, with mitred corners."""
    out = []
    for i, (x, y) in enumerate(line):
        normals = []
        for (ax, ay), (bx, by) in zip(line[max(0, i-1):i+1], line[max(0, i-1)+1:i+2]):
            n = sqrt((bx-ax)**2+(by-ay)**2)
            normals.append((-(by-ay)/n, (bx-ax)/n))
        nx, ny = sum(n[0] for n in normals), sum(n[1] for n in normals)
        k = d*len(normals)/(nx*nx+ny*ny)
        out.append((x+nx*k, y+ny*k))
    return out


def coping(line, width, z0, z1, block=1.15, joint=.014):
    """Stone blocks along a polyline, their inner edge to its left."""
    inner = inset(line, width)
    for a, b, c, d in zip(line, line[1:], inner, inner[1:]):
        length = sqrt((b[0]-a[0])**2+(b[1]-a[1])**2)
        n = max(1, round(length/block))
        gap = joint/length/2
        for i in range(n):
            s, t = i/n+gap, (i+1)/n-gap
            prism('stone', [mix(a, b, s), mix(a, b, t), mix(c, d, t), mix(c, d, s)], z0, z1)


def mix(p, q, k):
    return p[0]+(q[0]-p[0])*k, p[1]+(q[1]-p[1])*k


def clip(points, axis, limit, keep):
    """One Sutherland-Hodgman step: keep the side where keep*(value-limit) >= 0."""
    out = []
    for p, q in zip(points, points[1:]+points[:1]):
        a, b = keep*(p[axis]-limit), keep*(q[axis]-limit)
        if a >= 0:
            out.append(p)
        if a*b < 0:
            t = a/(a-b)
            out.append(mix(p, q, t))
    return out


# ------------------------------------------------------------------ gates
def leaf(name, x, y, side, turn, length=LEAF, mitre=pi/2-TRAVEL):
    """A leaf along local +X from its heel post. Local +Y * side faces the
    Gouwe when closed; the boards are on the other face, against the Haven."""
    section(name, x, y, turn)
    h = THICK/2

    def slab(mat, u0, u1, v0, v1, z0, z1):
        v0, v1 = sorted((v0*side, v1*side))
        box(mat, u0, u1, v0, v1, z0, z1)
    top = SILL+LEAF_H
    # heel post, rounded towards the hollow quoin, and the bevelled mitre post
    heel = [(h*cos(t), h*sin(t)) for t in [pi/2+pi*i/6 for i in range(7)]]
    prism('oak', heel+[(.14, -h), (.14, h)], SILL-.06, PLATFORM+.1)
    cut = h*tan(mitre)
    prism('oak', [(length-.22, -h), (length+cut*side, -h), (length-cut*side, h),
                  (length-.22, h)], SILL, top+.04)
    for z, d in ((SILL, .26), (SILL+.8, .2), (SILL+1.62, .2), (top-.24, .24)):
        slab('oak', .1, length-.2, -h+.05, h, z, z+d)
    # brace from the foot of the heel post up to the mitre post
    a, b = (.14, SILL+.3), (length-.22, top-.3)
    solid('oak', *[[(u, v*side, z) for u, z in ((a[0], a[1]-.1), (b[0], b[1]-.1),
                                                (b[0], b[1]+.1), (a[0], a[1]+.1))]
                   for v in (-h+.05, h-.03)])
    # diagonal boards, alternately a little proud so the joints read
    u0, u1, z0, z1 = .1, length-.2, SILL+.02, top-.02
    rise, step = (u1-u0)*.75, .3
    for i in range(-int(rise/step)-1, int((z1-z0)/step)+1):
        z = z0+i*step
        board = [(u0, z), (u1, z+rise), (u1, z+rise+step), (u0, z+step)]
        board = clip(clip(board, 1, z0, 1), 1, z1, -1) if len(board) > 2 else []
        if len(board) > 2:
            proud = .012*(i % 2)
            solid('old oak' if i % 2 else 'oak',
                  *[[(u, v*side, w) for u, w in board] for v in (-h-proud, -h+.05)])
    # paddle over an opening low in the leaf, lifted by a pierced oak post
    u = length*.56
    slab('timber', u-.3, u+.3, h, h+.05, SILL+.3, SILL+.8)
    slab('oak', u-.05, u+.05, h, h+.07, SILL+.75, top+.8)
    for i in range(4):
        slab('iron', u-.06, u+.06, h+.02, h+.08, top+.18+i*.15, top+.21+i*.15)
    # iron straps on both faces at the heel and the mitre post
    for z in (SILL+.08, SILL+.86, SILL+1.68, top-.17):
        for v0, v1 in ((h, h+.018), (-h-.028, -h)):
            slab('iron', -.02, .75, v0, v1, z, z+.075)
            slab('iron', length-.62, length-.05, v0, v1, z, z+.075)
    # footboard and handrail
    slab('oak', .12, length-.1, -.17, .17, top, top+.05)
    posts = (.35, length*.5, length-.3)
    for u in posts:
        slab('oak', u-.035, u+.035, -.16, -.09, top, top+.98)
    slab('oak', .2, length-.15, -.165, -.085, top+.96, top+1.03)
    slab('oak', .3, length-.25, -.15, -.1, top+.5, top+.55)


def anchor(x, y, side):
    """Collar round the heel post, tied back into the coping."""
    section('Halsbeugels')
    z = PLATFORM+.012
    ring = [(x+.17*cos(i*pi/6), y+.17*sin(i*pi/6)) for i in range(12)]
    core = [(x+.105*cos(i*pi/6), y+.105*sin(i*pi/6)) for i in range(12)]
    for i in range(12):
        j = (i+1) % 12
        prism('iron', [ring[i], ring[j], core[j], core[i]], z, z+.055)
    for dx, dy in ((-.75, .55), (.15, 1.0)):
        n = sqrt(dx*dx+dy*dy)
        ux, uy = dx/n, dy/n*side
        a, b = (x+ux*.15, y+uy*.15), (x+ux*n, y+uy*n)
        prism('iron', [(a[0]-uy*.04, a[1]+ux*.04), (a[0]+uy*.04, a[1]-ux*.04),
                       (b[0]+uy*.04, b[1]-ux*.04), (b[0]-uy*.04, b[1]+ux*.04)], z, z+.03)
        box('iron', b[0]-.07, b[0]+.07, b[1]-.07, b[1]+.07, z, z+.09)


recesses = [(GATE_X-.17, GATE_X+LEAF+.14, 2.66)]
swing = TRAVEL*(1-OPENED)
for side, name in ((-1, 'Puntdeur west'), (1, 'Puntdeur oost')):
    # west: +Y faces the Gouwe once closed; east is its mirror image
    leaf(name, GATE_X, side*PIVOT_Y, -side, -side*swing)
    anchor(GATE_X, side*PIVOT_Y, side)

if CROSSING:
    # 1778: Haven pair (hinged down-harbour) and longer Gouwe pair, meeting in a cross
    apex = 2.6
    for label, sign, angle in (('Gouwe', 1, radians(42)), ('Haven', -1, radians(35))):
        span = 2.52
        length = span/cos(angle)
        hinge = apex-sign*span*tan(angle)
        for side, wing in ((-1, 'west'), (1, 'oost')):
            turn = -side*(pi/2-angle)
            leaf(f'Kruisdeur {label} {wing}', hinge, side*span, -side*sign,
                 turn if sign > 0 else pi-turn, length, angle)
            anchor(hinge, side*span, side)
    recesses.insert(0, (.1, 4.6, 2.95))
    section('Omloopriolen')
    for side in (-1, 1):
        for x in (-.45, 1.4):
            box('iron', x-.35, x+.35, *sorted((side*(HALF-.02), side*(HALF+.1))), -.7, 0.1)
        box('oak', .6, .75, *sorted((side*4.2, side*4.35)), PLATFORM, PLATFORM+1.1)
        rod('iron', (.2, side*4.27, PLATFORM+.95), (1.15, side*4.27, PLATFORM+.95), .025)

# ------------------------------------------------------------------ lock head
section('Sluishoofd')
for side in (-1, 1):
    # pointed sill the closed leaves bear against
    prism('stone', [(GATE_X-.75, 0), (GATE_X-.75, side*(HALF+.3)), (GATE_X-.12, side*(HALF+.3)),
                    (GATE_X+LEAF*cos(TRAVEL)-.12, 0)], BED, SILL+.12)
    flip = lambda pts: [(x, y*side) for x, y in pts]
    line = [(X1, HALF)]
    for a, b, depth in recesses:
        line += [(a, HALF), (a, depth), (b, depth), (b, HALF)]
    line += [(X2-1.5, HALF), (X2, HALF+1.5), (X2, BANK-.1)]
    prism('brick', flip(line+[(X2, BANK+.3), (X1, BANK+.3)]), BED, PLATFORM-.2)
    # klinker paving inside a stone edge
    edge = inset(line, .62)
    prism('brick', flip([(X1, HALF+.55)]+edge[1:-1]+[(X2-.62, BANK), (X1, BANK)]), PLATFORM-.21, PLATFORM-.02)
    marks = len(parts.get((group, 'stone'), ([], []))[0])
    coping(line, .62, PLATFORM-.2, PLATFORM)
    if side < 0:
        vertices = parts[(group, 'stone')][0]
        vertices[marks:] = [(x, -y, z) for x, y, z in vertices[marks:]]
    # stone quoins: recess ends (the hollow quoins) and the harbour corners
    for a, b, depth in recesses:
        for x in (a-.36, b+.02):
            for i in range(9):
                w = .34 if i % 2 else .5
                lo, hi = (x+.34-w, x+.34) if x < a else (x, x+w)
                box('stone', lo, hi, *sorted((side*(HALF-.012), side*(HALF+.2))),
                    -1.2+i*.333, -1.2+(i+1)*.333-.014)
    for i in range(9):
        w = .3 if i % 2 else .48
        box('stone', X2-1.5-w, X2-1.5, *sorted((side*(HALF-.012), side*(HALF+.2))),
            -1.2+i*.333, -1.2+(i+1)*.333-.014)

section('Straatmuren')
for side in (-1, 1):
    top = STREET[side]
    y = sorted((side*(BANK-.06), side*(BANK+.34)))
    box('brick', X1, X2, *y, PLATFORM-.3, top+.02)
    n = 10
    for i in range(n):
        a, b = (X1+(X2-X1)*(i+k)/n for k in (0, 1))
        box('stone', a+.007, b-.007, *sorted((side*(BANK-.12), side*(BANK+.42))), top-.02, top+.16)

# ------------------------------------------------------------------ bridge
section('Sluisbrug')
WEST, EAST = -8.6, 8.6          # past the banks


def deck(y):
    t = (y-WEST)/(EAST-WEST)
    street = STREET[-1]+(STREET[1]-STREET[-1])*t
    return street+.07+.66*(1-(2*t-1)**2)


steps = 28
ys = [WEST+(EAST-WEST)*i/steps for i in range(steps+1)]
arch = [(HALF*cos(pi-pi*i/20), SPRING+(CROWN-SPRING)*sin(pi*i/20)) for i in range(21)]
across('brick', [(WEST, BED), (-HALF, BED)]+arch+[(HALF, BED), (EAST, BED)]
       + [(y, deck(y)-.06) for y in reversed(ys)], X0, X1)
across('cobble', [(y, deck(y)-.1) for y in ys]+[(y, deck(y)) for y in reversed(ys)], X0+.03, X1-.03)

for x, out, reach in ((X1, 1, 6.15), (X0, -1, None)):
    # arch ring: rubbed brick with stone springers, haunches and key
    n = 17
    for i in range(n):
        gap = .006
        ring = []
        for t, r in ((i/n+gap, 0), ((i+1)/n-gap, 0), ((i+1)/n-gap, .36), (i/n+gap, .36)):
            a = pi*(1-t)
            ring.append(((HALF+r)*cos(a), SPRING+(CROWN-SPRING+r)*sin(a)))
        stone = i in (0, 4, 8, 12, 16)
        across('stone' if stone else 'old brick', ring, *sorted((x-out*.1, x+out*(.07 if stone else .04))))
    lo, hi = (-reach, reach) if reach else (WEST, EAST)
    line = [lo+(hi-lo)*i/20 for i in range(21)]
    faces = sorted((x-out*.42, x-out*.02))
    across('brick', [(y, deck(y)-.3) for y in line]+[(y, deck(y)+.82) for y in reversed(line)], *faces)
    for a, b in zip(line, line[1:]):
        across('stone', [(a+.006, deck(a)+.8), (b-.006, deck(b)+.8), (b-.006, deck(b)+.95),
                         (a+.006, deck(a)+.95)], faces[0]-.05, faces[1]+.05)
    for y in (lo, hi):
        box('stone', x-out*.22-.27, x-out*.22+.27, y-.27, y+.27, deck(y)-.3, deck(y)+1.08)

# ------------------------------------------------------------------ stairs and gear
section('Trappen')
for side in (-1, 1):
    y0, y1 = side*6.42, side*(BANK-.06)
    start = deck(side*6.9)
    n = round((start-PLATFORM)/.185)
    rise, going = (start-PLATFORM)/n, .28
    for i in range(1, n):
        x = X1-.02+(i-1)*going
        box('brick', x, x+going, *sorted((y0, y1)), PLATFORM-.1, start-i*rise-.09)
        box('stone', x, x+going+.03, *sorted((y0-side*.03, y1)), start-i*rise-.09, start-i*rise)

section('Uitrusting')
for side in (-1, 1):
    # oak mooring posts on the platforms and at the harbour mouth
    for x, y, z0, z1, r in ((1.0, 3.6, PLATFORM-.1, PLATFORM+.72, .13),
                            (X2-1.0, 4.5, PLATFORM-.1, PLATFORM+.72, .13),
                            (X2+.35, HALF+1.95, BED, PLATFORM+.9, .17)):
        rod('timber', (x, side*y, z0), (x, side*y, z1), r, 8)
        rod('iron', (x, side*y, z1-.16), (x, side*y, z1-.1), r+.012, 8)
    for x in (GATE_X-2.4, X2-2.4):
        rod('iron', (x-.12, side*(HALF-.05), 1.25), (x+.12, side*(HALF-.05), 1.25), .025)
# boat hook (schippershaak) for working the leaves, laid along the platform
a, b = (GATE_X-3.9, -4.4, PLATFORM+.03), (GATE_X+.3, -3.75, PLATFORM+.03)
rod('oak', a, b, .03)
rod('iron', b, (b[0]+.3, b[1]+.05, b[2]), .016)
rod('iron', (b[0]+.08, b[1]+.01, b[2]), (b[0]+.02, b[1]+.2, b[2]), .016)

# ------------------------------------------------------------------ write
materials = {}
for name, color in palette.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [(c/255)**2.2 for c in bytes.fromhex(color)]+[1]
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .88
    materials[name] = mat
holders = {}
triangles = 0
for (name, material), (verts, faces) in parts.items():
    if name not in holders:
        holder = bpy.data.objects.new(name, None)
        scene.collection.objects.link(holder)
        holder.parent = root
        x, y, turn = places[name]
        holder.location = (x, y, 0)
        holder.rotation_euler.z = turn
        holders[name] = holder
    mesh = bpy.data.meshes.new(f'{name} · {material}')
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(materials[material])
    triangles += sum(len(p.vertices)-2 for p in mesh.polygons)
    obj = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = holders[name]
bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
print(f'sluis: {triangles} triangles')
