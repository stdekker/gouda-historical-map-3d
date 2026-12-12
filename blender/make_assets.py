"""
Generate low-detail placeholder assets for the Gouda scene and export each one
as its own GLB, so they can be replaced one by one later.

    blender/run.sh blender/make_assets.py ./public/assets [./blender/gouda_assets.blend]

Conventions (Blender, Z-up; the glTF exporter converts to Y-up):
  * units are metres, origin at the centre of the footprint, on the ground
  * the long axis / ridge of a building runs along +X
  * gates: the road passes through along X; church: tower at -X, choir at +X
  * windmill sails hang under an empty named "sails" (rotate around its local X)
  * materials are flat colours named after their role (wall, roof, stone...)
"""
import bpy, bmesh, sys, os, math, random

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(args[0] if args else os.path.join(os.path.dirname(__file__), '..', 'public', 'assets'))
BLEND = args[1] if len(args) > 1 else None
os.makedirs(OUT, exist_ok=True)

# ----------------------------------------------------------------- helpers
MATS = {}


def mat(name, rgb, rough=0.85):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*rgb, 1.0)
    p.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*rgb, 1.0)
    MATS[name] = m
    return m


def srgb(h):
    """'#rrggbb' -> linear rgb tuple."""
    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(h[i:i + 2], 16)) for i in (1, 3, 5))


WALL = lambda: mat('wall', srgb('#a4573b'))      # brick; tinted per house in the scene
BRICK = lambda: mat('brick', srgb('#9c5a3c'))
ROOF = lambda: mat('roof', srgb('#b3472d'))
SLATE = lambda: mat('slate', srgb('#4a5560'))
STONE = lambda: mat('stone', srgb('#b8b0a0'))
WOOD = lambda: mat('wood', srgb('#6b4a2f'))
CLOTH = lambda: mat('cloth', srgb('#eae2cc'))
LEAF = lambda: mat('leaf', srgb('#4f7a3a'))
WINDOW = lambda: mat('window', srgb('#2b2f36'), 0.3)
# weathered oak of the post mill
TIMBER = lambda: mat('timber', srgb('#4a3c30'))      # cladding boards
BATTEN = lambda: mat('batten', srgb('#2f251d'))      # board joints, corner posts
FRAME = lambda: mat('frame', srgb('#5e4d3d'))        # trestle, stairs, sails
SHINGLE = lambda: mat('shingle', srgb('#3a3632'))
THATCH = lambda: mat('thatch', srgb('#5a4e3c'))
# house details
TRIM = lambda: mat('trim', srgb('#d8ccae'))          # window frames, copings
OAK = lambda: mat('oak', srgb('#7a5a3a'))            # doors, shop front, bargeboards
SHUTTER_GREEN = lambda: mat('shutter_green', srgb('#6c7a52'))
SHUTTER_RED = lambda: mat('shutter_red', srgb('#7c3027'))
DOOR_GREEN = lambda: mat('door_green', srgb('#2f4935'))
IRON = lambda: mat('iron', srgb('#26282b'))           # wall anchors (not 'window': that glows at night)
# lindens: two leaf shades (tinted per tree in the scene) and grey-brown bark
FOLIAGE = lambda: mat('foliage', srgb('#5d8c3a'))
FOLIAGE_DARK = lambda: mat('foliage_dark', srgb('#41682c'))
BARK = lambda: mat('bark', srgb('#55493f'))


def mesh_obj(name, verts, faces, material, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    if parent:
        ob.parent = parent
    return ob


def box(name, sx, sy, sz, material, x=0, y=0, z=0, parent=None):
    """Axis-aligned box, (x, y) is the footprint centre, z is the bottom."""
    hx, hy = sx / 2, sy / 2
    v = [(x - hx, y - hy, z), (x + hx, y - hy, z), (x + hx, y + hy, z), (x - hx, y + hy, z),
         (x - hx, y - hy, z + sz), (x + hx, y - hy, z + sz), (x + hx, y + hy, z + sz), (x - hx, y + hy, z + sz)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return mesh_obj(name, v, f, material, parent)


def gable_roof(name, sx, sy, z, h, material, x=0, y=0, overhang=0.3, ridge_x=True, parent=None):
    """Prism roof; ridge along X (default) or Y, base at height z."""
    if ridge_x:
        hx, hy = sx / 2 + overhang * 0.5, sy / 2 + overhang
        v = [(x - hx, y - hy, z), (x + hx, y - hy, z), (x + hx, y + hy, z), (x - hx, y + hy, z),
             (x - hx, y, z + h), (x + hx, y, z + h)]
        f = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    else:
        hx, hy = sx / 2 + overhang, sy / 2 + overhang * 0.5
        v = [(x - hx, y - hy, z), (x + hx, y - hy, z), (x + hx, y + hy, z), (x - hx, y + hy, z),
             (x, y - hy, z + h), (x, y + hy, z + h)]
        f = [(1, 2, 5, 4), (3, 0, 4, 5), (0, 1, 4), (2, 3, 5), (0, 3, 2, 1)]
    return mesh_obj(name, v, f, material, parent)


def pyramid(name, sx, sy, z, h, material, x=0, y=0, parent=None):
    hx, hy = sx / 2, sy / 2
    v = [(x - hx, y - hy, z), (x + hx, y - hy, z), (x + hx, y + hy, z), (x - hx, y + hy, z), (x, y, z + h)]
    f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 3, 2, 1)]
    return mesh_obj(name, v, f, material, parent)


def prism_gable_wall(name, sx, sy, wall_h, gable_h, material, x=0, y=0, parent=None):
    """House body with triangular gable ends (ridge along X)."""
    hx, hy = sx / 2, sy / 2
    v = [(x - hx, y - hy, 0), (x + hx, y - hy, 0), (x + hx, y + hy, 0), (x - hx, y + hy, 0),
         (x - hx, y - hy, wall_h), (x + hx, y - hy, wall_h), (x + hx, y + hy, wall_h), (x - hx, y + hy, wall_h),
         (x - hx, y, wall_h + gable_h), (x + hx, y, wall_h + gable_h)]
    f = [(0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 9, 5), (3, 0, 4, 8, 7), (0, 3, 2, 1)]
    return mesh_obj(name, v, f, material, parent)


def cylinder(name, r, h, material, z=0, x=0, y=0, seg=12, r_top=None, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r,
                          radius2=r if r_top is None else r_top, depth=h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(x, y, z + h / 2))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    if parent:
        ob.parent = parent
    return ob


def ico(name, r, material, x=0, y=0, z=0, sub=1, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(x, y, z))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    if parent:
        ob.parent = parent
    return ob


def solid(name, verts, faces, material, parent=None):
    """Like mesh_obj, but with the face normals made consistent (outward)."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    if parent:
        ob.parent = parent
    return ob


def _extrude(name, a, b, material, parent=None):
    """Solid between two matching closed loops of points a and b."""
    n = len(a)
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return solid(name, list(a) + list(b), faces, material, parent)


def profile_extrude(name, pts, y0, y1, material, parent=None):
    """Extrude a closed (x, z) profile across y0..y1."""
    return _extrude(name, [(x, y0, z) for x, z in pts], [(x, y1, z) for x, z in pts], material, parent)


def extrude_x(name, pts, x0, x1, material, parent=None):
    """Extrude a closed (y, z) profile along x0..x1."""
    return _extrude(name, [(x0, y, z) for y, z in pts], [(x1, y, z) for y, z in pts], material, parent)


def _frame(p0, p1):
    """Unit direction from p0 to p1, plus a horizontal side and an 'up' normal to it."""
    from mathutils import Vector
    a, b = Vector(p0), Vector(p1)
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.99 else Vector((1, 0, 0))).normalized()
    return a, b, side, side.cross(d)


def beam(name, p0, p1, w, h, material, w1=None, h1=None, parent=None):
    """Square-cut timber from p0 to p1: w across (horizontal), h the other way;
    w1/h1 taper it towards p1."""
    a, b, s, u = _frame(p0, p1)
    v = []
    for c, ww, hh in ((a, w, h), (b, w if w1 is None else w1, h if h1 is None else h1)):
        v += [tuple(c + s * (i * ww / 2) + u * (j * hh / 2)) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return _extrude(name, v[:4], v[4:], material, parent)


def rod(name, p0, p1, r, material, seg=8, r1=None, parent=None):
    """Round(ish) prism from p0 to p1."""
    a, b, s, u = _frame(p0, p1)
    ring = [(math.cos(2 * math.pi * k / seg), math.sin(2 * math.pi * k / seg)) for k in range(seg)]
    loop = lambda c, rr: [tuple(c + s * (x * rr) + u * (y * rr)) for x, y in ring]
    return _extrude(name, loop(a, r), loop(b, r if r1 is None else r1), material, parent)


def new_asset(name):
    """Empty root for an asset; everything else is parented to it."""
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    layer = bpy.context.view_layer.layer_collection.children[name]
    bpy.context.view_layer.active_layer_collection = layer
    root = bpy.data.objects.new(name, None)
    coll.objects.link(root)
    return root, coll


def finish(name, root, coll, merge=True):
    """Optionally join all meshes per material, then export the collection to GLB."""
    children = [o for o in coll.objects if o.type == 'MESH']
    if merge:
        by_mat = {}
        for o in children:
            if o.name == 'sails' or o.parent is not root and o.parent is not None and o.parent.name == 'sails':
                continue
            by_mat.setdefault(o.data.materials[0].name, []).append(o)
        for mname, objs in by_mat.items():
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            if len(objs) > 1:
                bpy.ops.object.join()
            objs[0].name = '%s_%s' % (name, mname)
            objs[0].data.name = objs[0].name
            objs[0].parent = root
    bpy.ops.object.select_all(action='DESELECT')
    for o in coll.objects:
        o.select_set(True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_animations=False)
    print('exported', path)


# ----------------------------------------------------------------- reset
bpy.ops.wm.read_factory_settings(use_empty=True)

# ----------------------------------------------------------------- houses
# Three canal-house types after a reference sheet: ridge along X, street gable
# at +X. house_a: cobbler's shop (timber shop front, boarded gable),
# house_b: brick dwelling (stepped gable, stone plinth), house_c: weaver's
# cottage (low brick house, shutters). Facade detail is flat quads laid on the
# wall, so each house stays at a few hundred triangles (they are instanced by
# the thousand). Footprints are shared with the placement code; the scene tints
# the materials named "wall" and "roof" per house.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from house_specs import HOUSES, ROOF_OVERHANG


def facade(name, x, y, z, w, h, material, parent):
    """Quad on the street gable facing +X: centre y, bottom z."""
    v = [(x, y - w / 2, z), (x, y + w / 2, z), (x, y + w / 2, z + h), (x, y - w / 2, z + h)]
    return mesh_obj(name, v, [(0, 1, 2, 3)], material, parent)


def side_quad(name, x0, x1, y, z, h, material, parent):
    """Quad on a side wall (at y, facing away from the centre)."""
    v = [(x0, y, z), (x1, y, z), (x1, y, z + h), (x0, y, z + h)]
    return mesh_obj(name, v if y < 0 else v[::-1], [(0, 1, 2, 3)], material, parent)


def window(x, y, z, w, h, parent, shutter=None, transom=0.62):
    """Cross window: frame, glass, mullion and transom; optional shutters."""
    facade('win_frame', x + 0.02, y, z - 0.12, w + 0.24, h + 0.22, TRIM(), parent)
    facade('win_glass', x + 0.04, y, z, w, h, WINDOW(), parent)
    facade('win_mullion', x + 0.05, y, z, 0.08, h, TRIM(), parent)
    facade('win_transom', x + 0.05, y, z + h * transom, w, 0.08, TRIM(), parent)
    if shutter:
        for s in (-1, 1):
            facade('shutter', x + 0.03, y + s * (w * 0.75 + 0.14), z, w / 2, h, shutter, parent)


def chimney(x, y, z0, z1, parent):
    box('chimney', 0.75, 0.9, z1 - z0, WALL(), x=x, y=y, z=z0, parent=parent)
    box('chimney_cap', 0.95, 1.1, 0.18, TRIM(), x=x, y=y, z=z1, parent=parent)
    # empty "smoke*" at the flue: the scene emits chimney smoke from here
    flue = bpy.data.objects.new('smoke', None)
    bpy.context.collection.objects.link(flue)
    flue.parent = parent
    flue.location = (x, y, z1 + 0.25)


def bargeboards(x, hy, wh, rh, parent):
    """Boards along the roof edge of the front gable."""
    e = hy + ROOF_OVERHANG
    for s in (-1, 1):
        beam('bargeboard', (x, s * e, house_roof_z(e, hy, wh, rh) - 0.12), (x, 0, wh + rh + 0.13), 0.1, 0.32, OAK(), parent=parent)


ROOF_T = 0.25                                # roof thickness (vertical)


def house_roof_z(y, hy, wh, rh):
    """Height of the top of the roof at y."""
    return wh + rh * (1 - abs(y) / hy) + ROOF_T


def shell_roof(x0, x1, hy, wh, rh, parent):
    """Roof slabs lying on the gable walls, overhanging the sides; open
    underneath, so the gable walls show at the ends."""
    e = hy + ROOF_OVERHANG
    low = wh - rh * ROOF_OVERHANG / hy
    prof = [(-e, low + ROOF_T), (0, wh + rh + ROOF_T), (e, low + ROOF_T), (e, low), (0, wh + rh), (-e, low)]
    return extrude_x('roof', prof, x0, x1, ROOF(), parent=parent)


def cottage(name, dx, wy, wh, rh):
    root, coll = new_asset(name)
    X, hy = dx / 2, wy / 2
    prism_gable_wall('body', dx, wy, wh, rh, WALL(), parent=root)
    shell_roof(-X - ROOF_OVERHANG / 2, X + ROOF_OVERHANG / 2, hy, wh, rh, root)
    bargeboards(X + ROOF_OVERHANG / 2 + 0.05, hy, wh, rh, root)
    window(X, -hy * 0.3, 1.0, 1.7, 1.35, root, shutter=SHUTTER_GREEN())
    facade('door_frame', X + 0.02, hy * 0.45, 0, 1.25, 2.35, TRIM(), root)
    facade('door', X + 0.04, hy * 0.45, 0, 1.0, 2.2, OAK(), root)
    facade('hatch_frame', X + 0.02, 0, wh + 0.55, 1.0, 1.3, TRIM(), root)
    facade('hatch', X + 0.04, 0, wh + 0.65, 0.8, 1.1, OAK(), root)
    chimney(X - 0.6, 0, wh + rh - 1.0, wh + rh + 1.2, root)
    finish(name, root, coll)


def shop(name, dx, wy, wh, rh):
    root, coll = new_asset(name)
    X, hy = dx / 2, wy / 2
    prism_gable_wall('body', dx, wy, wh, rh, WALL(), parent=root)
    shell_roof(-X - ROOF_OVERHANG / 2, X + ROOF_OVERHANG / 2, hy, wh, rh, root)
    bargeboards(X + ROOF_OVERHANG / 2 + 0.05, hy, wh, rh, root)
    # boarded gable with a few dark battens and a loading hatch
    mesh_obj('gable_boards', [(X + 0.02, -hy, wh), (X + 0.02, hy, wh), (X + 0.02, 0, wh + rh)], [(0, 1, 2)], TIMBER(), root)
    for k in (0.3, 0.55, 0.78):
        half = hy * (1 - k)
        facade('board_line', X + 0.03, 0, wh + rh * k, 2 * half, 0.05, BATTEN(), root)
    facade('hatch', X + 0.04, 0, wh + 0.9, 0.9, 1.2, OAK(), root)
    # timber shop front: posts, bressummer, shop window with awning and counter
    facade('front', X + 0.02, 0, 0, wy, wh, OAK(), root)
    for s in (-1, 1):
        beam('post', (X + 0.1, s * (hy - 0.14), 0), (X + 0.1, s * (hy - 0.14), wh), 0.28, 0.28, OAK(), parent=root)
    beam('bressummer', (X + 0.12, -hy, wh - 0.15), (X + 0.12, hy, wh - 0.15), 0.3, 0.3, OAK(), parent=root)
    sy, sw = -hy * 0.33, wy * 0.48
    facade('shop_window', X + 0.04, sy, 1.15, sw, 1.35, WINDOW(), root)
    for k in (-1, 0, 1):
        facade('shop_mullion', X + 0.05, sy + k * sw / 3, 1.15, 0.08, 1.35, OAK(), root)
    beam('awning', (X, sy, 2.85), (X + 0.85, sy, 2.45), sw + 0.3, 0.07, OAK(), parent=root)
    beam('counter', (X, sy, 1.05), (X + 0.5, sy, 1.05), sw + 0.2, 0.08, OAK(), parent=root)
    facade('door_upper', X + 0.04, hy * 0.5, 1.2, 1.0, 1.1, WINDOW(), root)
    facade('door', X + 0.05, hy * 0.5, 0, 1.0, 1.2, BATTEN(), root)
    chimney(X - 0.6, 0, wh + rh - 1.0, wh + rh + 1.2, root)
    finish(name, root, coll)


def dwelling(name, dx, wy, wh, rh, steps=4):
    root, coll = new_asset(name)
    X, hy, T = dx / 2, wy / 2, 0.35          # T: thickness of the stepped gable
    # body and roof stop behind the stepped front gable
    prism_gable_wall('body', dx - T + 0.05, wy, wh, rh, WALL(), x=-(T - 0.05) / 2, parent=root)
    shell_roof(-X - ROOF_OVERHANG / 2, X - 0.2, hy, wh, rh, root)
    ys = [hy * (1 - k / (steps + 0.5)) for k in range(steps + 1)]
    hs = [house_roof_z(ys[k + 1], hy, wh, rh) + 0.45 for k in range(steps)]
    top = wh + rh + 0.6
    right = [(hy, 0)]
    for k in range(steps):
        right += [(ys[k], hs[k]), (ys[k + 1], hs[k])]
    right += [(ys[steps], top)]
    prof = right + [(-y, z) for y, z in reversed(right)]
    extrude_x('stepped_gable', prof, X - T, X, WALL(), parent=root)
    for k in range(steps):                   # stone copings on the steps
        w = ys[k] - ys[k + 1] + 0.08
        for s in (-1, 1):
            box('coping', T + 0.1, w, 0.12, TRIM(), x=X - T / 2, y=s * (ys[k] + ys[k + 1]) / 2, z=hs[k], parent=root)
    box('coping', T + 0.1, 2 * ys[steps] + 0.1, 0.12, TRIM(), x=X - T / 2, z=top, parent=root)
    chimney(X - T / 2 - 0.1, 0, top + 0.12, top + 1.2, root)
    chimney(-X + 1.0, 0, wh + rh - 1.0, wh + rh + 1.0, root)
    # white stone plinth on the front and sides
    facade('plinth', X + 0.02, 0, 0, wy + 0.04, 0.95, STONE(), root)
    for s in (-1, 1):
        side_quad('plinth', -X, X + 0.02, s * (hy + 0.02), 0, 0.95, STONE(), root)
    # two floors of cross windows with red shutters; green door with fanlight
    window(X, -hy * 0.4, 1.35, 1.3, 1.85, root, shutter=SHUTTER_RED())
    for s in (-1, 1):
        window(X, s * hy * 0.42, wh * 0.6, 1.15, 1.7, root, shutter=SHUTTER_RED())
    facade('door_frame', X + 0.02, hy * 0.45, 0, 1.3, 3.15, TRIM(), root)
    facade('door', X + 0.04, hy * 0.45, 0, 1.05, 2.45, DOOR_GREEN(), root)
    facade('fanlight', X + 0.04, hy * 0.45, 2.55, 1.05, 0.45, WINDOW(), root)
    window(X, 0, wh + 1.5, 0.7, 0.9, root)
    for s in (-1, 1):                        # iron wall anchors
        for z in (wh * 0.5, wh - 0.4):
            facade('anchor', X + 0.04, s * (hy - 0.3), z - 0.3, 0.08, 0.6, IRON(), root)
    finish(name, root, coll)


BUILD = {'house_a': shop, 'house_b': dwelling, 'house_c': cottage}
for name, dims in HOUSES.items():
    BUILD[name](name, *dims)

# ----------------------------------------------------------------- church
# St. Janskerk: long basilica (~120 m) with west tower; crossing roof.
root, coll = new_asset('church')
L, W = 100.0, 24.0
prism_gable_wall('nave', L, W, 16, 12, STONE(), x=6, parent=root)
gable_roof('nave_roof', L, W, 16, 12, SLATE(), x=6, parent=root)
for side in (-1, 1):                                   # low side aisles
    box('aisle%d' % side, L - 10, 8, 9, STONE(), x=8, y=side * (W / 2 + 4), parent=root)
    gable_roof('aisle_roof%d' % side, L - 10, 8, 9, 3, SLATE(), x=8, y=side * (W / 2 + 4), overhang=0.2, parent=root)
prism_gable_wall('transept', 18, W + 26, 16, 12, STONE(), x=20, parent=root).rotation_euler.z = 0
gable_roof('transept_roof', 18, W + 26, 16, 12, SLATE(), x=20, ridge_x=False, parent=root)
cylinder('choir', 12, 16, STONE(), x=L / 2 + 6, seg=8, parent=root)
cylinder('choir_roof', 12.5, 10, SLATE(), z=16, x=L / 2 + 6, seg=8, r_top=0.5, parent=root)
box('tower', 13, 13, 48, STONE(), x=-L / 2, parent=root)
box('tower_top', 9, 9, 8, STONE(), x=-L / 2, z=48, parent=root)
cylinder('spire', 5.5, 14, SLATE(), z=56, x=-L / 2, seg=8, r_top=0.2, parent=root)
finish('church', root, coll)

# ----------------------------------------------------------------- townhall
# Stadhuis (1450s, late gothic): free-standing block, steep roof, turrets.
root, coll = new_asset('townhall')
prism_gable_wall('body', 24, 13, 14, 12, STONE(), parent=root)
gable_roof('roof', 24, 13, 14, 12, SLATE(), parent=root)
for sx in (-1, 1):
    for sy in (-1, 1):
        cylinder('turret', 1.0, 22, STONE(), x=sx * 11.5, y=sy * 6.0, seg=8, parent=root)
        cylinder('turret_cap', 1.3, 4, SLATE(), z=22, x=sx * 11.5, y=sy * 6.0, seg=8, r_top=0.05, parent=root)
box('steps', 4, 8, 2.5, STONE(), x=14, parent=root)
cylinder('ridge_spire', 1.2, 9, SLATE(), z=26, seg=6, r_top=0.05, parent=root)
finish('townhall', root, coll)

# ----------------------------------------------------------------- gate
root, coll = new_asset('gate')
for sy in (-1, 1):                                       # two piers either side of the passage
    box('pier%d' % sy, 12, 4.5, 11, BRICK(), y=sy * 4.25, parent=root)
box('lintel', 12, 13, 7, BRICK(), z=11, parent=root)
box('upper', 9, 9, 6, BRICK(), z=18, parent=root)
pyramid('cap', 10, 10, 24, 8, SLATE(), parent=root)
for sx in (-1, 1):
    for sy in (-1, 1):
        cylinder('corner', 2.0, 20, BRICK(), x=sx * 6, y=sy * 6.5, parent=root)
        cylinder('corner_cap', 2.3, 4.5, SLATE(), z=20, x=sx * 6, y=sy * 6.5, r_top=0.05, parent=root)
finish('gate', root, coll)

# ----------------------------------------------------------------- tower
root, coll = new_asset('tower')
cylinder('body', 4.5, 13, BRICK(), seg=12, parent=root)
cylinder('cap', 5.0, 6, SLATE(), z=13, seg=12, r_top=0.1, parent=root)
finish('tower', root, coll)

# ----------------------------------------------------------------- wall
# Unit-length rampart wall segment along X; scale X in the scene.
root, coll = new_asset('wall_segment')
box('wall', 1.0, 2.2, 6.0, BRICK(), parent=root)
box('walk', 1.0, 3.2, 0.4, STONE(), z=6.0, parent=root)
finish('wall_segment', root, coll)

# ----------------------------------------------------------------- windmill
# Post mill (standerdmolen): a wooden body (kast) on a central post (standerd),
# braced by quarterbars (schoren) from two crossed trestle beams on brick piers,
# all enclosed in a brick roundhouse (voeghuis) with a conical roof. Canvas
# sails at the front (+X), stairs and tail pole at the back (-X).
# The sails hang under the empty "sails", whose local X is the (tilted) shaft.
root, coll = new_asset('windmill')
KX, KY = 2.6, 2.1                        # half length (along the shaft) / width of the body
K0, K1, RISE = 5.8, 11.8, 1.3            # body bottom, top of the side walls, roof curve rise


def roof_z(y, lift=0.0):
    return K1 + lift + RISE * (1 - (y / KY) ** 2)


# trestle
for px, py in ((2.9, 0), (-2.9, 0), (0, 2.9), (0, -2.9)):
    box('pier', 0.9, 0.9, 0.7, BRICK(), x=px, y=py, parent=root)
box('crosstree_x', 6.8, 0.45, 0.45, FRAME(), z=0.7, parent=root)
box('crosstree_y', 0.45, 6.8, 0.45, FRAME(), z=0.72, parent=root)
rod('post', (0, 0, 0.7), (0, 0, 5.2), 0.4, FRAME(), r1=0.34, parent=root)
for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
    beam('quarterbar', (2.7 * dx, 2.7 * dy, 1.1), (0.35 * dx, 0.35 * dy, 4.0), 0.28, 0.28, FRAME(), parent=root)
# roundhouse around the trestle: the wall starts below ground for sloped sites,
# the roof cone stops just under the crowntree, leaving the post top in view
cylinder('roundhouse', 3.7, 2.7, BRICK(), z=-0.5, seg=20, parent=root)
cylinder('roundhouse_roof', 4.0, 2.65, THATCH(), z=2.15, seg=20, r_top=0.7, parent=root)
box('roundhouse_door', 1.0, 0.12, 1.8, WINDOW(), y=3.67, parent=root)
box('crowntree', 0.5, 4.4, 0.45, FRAME(), z=5.0, parent=root)
for sy in (-1, 1):
    box('sheer', 6.4, 0.35, 0.4, FRAME(), x=-0.3, y=sy * 1.4, z=5.4, parent=root)

# body: one solid with a curved top, clad in vertical boards
top = [(y, roof_z(y)) for y in [KY * (1 - 2 * i / 12) for i in range(13)]]
extrude_x('body', [(-KY, K0), (KY, K0)] + top, -KX, KX, TIMBER(), parent=root)
for sy in (-1, 1):
    x = -KX + 0.15
    while x < KX - 0.1:
        box('board', 0.07, 0.05, K1 - K0, BATTEN(), x=x, y=sy * (KY + 0.025), z=K0, parent=root)
        x += 0.35
for sx in (-1, 1):
    y = -KY + 0.15
    while y < KY - 0.1:
        box('board', 0.05, 0.07, roof_z(y) - K0 - 0.08, BATTEN(), x=sx * (KX + 0.025), y=y, z=K0, parent=root)
        y += 0.35
    for sy in (-1, 1):
        box('corner', 0.18, 0.18, K1 - K0, BATTEN(), x=sx * (KX + 0.03), y=sy * (KY + 0.03), z=K0, parent=root)
for z, h in ((K0, 0.22), (8.7, 0.14)):                      # sill and middle girt
    for s in (-1, 1):
        box('girt', 2 * KX + 0.12, 0.07, h, BATTEN(), y=s * (KY + 0.06), z=z, parent=root)
        box('girt', 0.07, 2 * KY + 0.12, h, BATTEN(), x=s * (KX + 0.06), z=z, parent=root)
for sy in (-1, 1):
    box('window', 0.6, 0.04, 0.6, WINDOW(), x=1.0, y=sy * (KY + 0.08), z=9.4, parent=root)
box('front_window', 0.04, 0.5, 0.5, WINDOW(), x=KX + 0.08, z=7.2, parent=root)
box('door', 0.04, 0.9, 1.9, WINDOW(), x=-KX - 0.08, z=K0 + 0.05, parent=root)

# curved roof, overhanging the sides and both ends
shell = [(y, roof_z(y, 0.06)) for y in [(KY + 0.25) * (-1 + 2 * i / 16) for i in range(17)]]
shell += [(y, z - 0.18) for y, z in reversed(shell)]
extrude_x('roof', shell, -KX - 0.35, KX + 0.35, SHINGLE(), parent=root)
beam('ridge', (-KX - 0.35, 0, roof_z(0, 0.1)), (KX + 0.35, 0, roof_z(0, 0.1)), 0.14, 0.1, BATTEN(), parent=root)

# back: landing, porch roof, stairs (trap) with handrails, tail pole (staart)
LX, STAIR_RUN = -KX - 0.82, 4.1                          # outer edge of the landing
box('landing', 0.85, 1.5, 0.1, FRAME(), x=-KX - 0.4, z=K0 - 0.1, parent=root)
gable_roof('porch_roof', 1.1, 1.4, K0 + 2.2, 0.45, SHINGLE(), x=-KX - 0.5, overhang=0.12, parent=root)
for sy in (-1, 1):
    beam('porch_post', (LX + 0.05, sy * 0.65, K0), (LX + 0.05, sy * 0.65, K0 + 2.2), 0.08, 0.08, FRAME(), parent=root)
    beam('landing_rail', (-KX, sy * 0.72, K0 + 0.95), (LX, sy * 0.72, K0 + 0.95), 0.06, 0.06, FRAME(), parent=root)


def stair_z(x):
    return K0 * (1 - (LX - x) / STAIR_RUN)


FOOT = LX - STAIR_RUN
for sy in (-1, 1):
    beam('stringer', (LX, sy * 0.56, K0), (FOOT, sy * 0.56, 0.1), 0.08, 0.28, FRAME(), parent=root)
    beam('handrail', (LX, sy * 0.6, K0 + 0.95), (FOOT + 0.25, sy * 0.6, stair_z(FOOT + 0.25) + 0.95), 0.06, 0.06, FRAME(), parent=root)
    for t in (0.0, 0.5, 0.94):
        x = LX - STAIR_RUN * t
        beam('rail_post', (x, sy * 0.6, stair_z(x)), (x, sy * 0.6, stair_z(x) + 0.95), 0.06, 0.06, FRAME(), parent=root)
n_steps = 20
for i in range(1, n_steps):
    x = LX - STAIR_RUN * i / n_steps
    beam('tread', (x, -0.52, stair_z(x) - 0.03), (x, 0.52, stair_z(x) - 0.03), 0.24, 0.05, FRAME(), parent=root)
beam('tail_pole', (-1.0, 0, 5.45), (-6.6, 0, 0.75), 0.3, 0.3, FRAME(), w1=0.22, h1=0.22, parent=root)
rod('tail_stake', (-6.6, 0, 0), (-6.6, 0, 0.8), 0.12, FRAME(), seg=6, parent=root)

# sails: windshaft tilted ~8 degrees up towards the front; the spinning empty
# "sails" sits on the shaft 1.1 m in front of the body, rotation untouched
shaft = bpy.data.objects.new('windshaft', None)
coll.objects.link(shaft)
shaft.parent = root
shaft.location = (KX, 0, 11.1)
shaft.rotation_euler = (0, -math.radians(8), 0)
hub = bpy.data.objects.new('sails', None)
coll.objects.link(hub)
hub.parent = shaft
hub.location = (1.1, 0, 0)

SAIL_R, LAT0 = 9.3, 2.0                  # whip length, start of the lattice


def spin(p, a):
    """Rotate (x, y, z) about the shaft (X) by a."""
    x, y, z = p
    return (x, y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a))


parts = [rod('windshaft_head', (-1.1, 0, 0), (0.3, 0, 0), 0.38, FRAME(), parent=hub)]
for i in range(4):
    a, xw = i * math.pi / 2, (0.12 if i % 2 == 0 else -0.12)   # the two whips cross at the hub
    P = lambda x, y, z: spin((x, y, z), a)
    # sails turn anticlockwise seen from the front: lattice on the trailing (+y) side
    parts.append(beam('whip', P(xw, 0, 0), P(xw, 0, SAIL_R), 0.34, 0.3, FRAME(), w1=0.16, h1=0.14, parent=hub))
    r = LAT0
    while r < SAIL_R - 0.05:
        parts.append(beam('sail_bar', P(xw, -0.38, r), P(xw, 1.72, r), 0.07, 0.07, FRAME(), parent=hub))
        r += 0.42
    for y in (-0.38, 0.62, 1.72):
        parts.append(beam('sail_lath', P(xw + 0.06, y, LAT0 - 0.05), P(xw + 0.06, y, SAIL_R), 0.06, 0.06, FRAME(), parent=hub))
    # canvas spread over the front of the lattice (the leading strip stays bare)
    quad = lambda x: [P(x, 0.0, LAT0), P(x, 1.7, LAT0), P(x, 1.7, SAIL_R - 0.1), P(x, 0.0, SAIL_R - 0.1)]
    parts.append(_extrude('canvas', quad(xw + 0.18), quad(xw + 0.2), CLOTH(), parent=hub))
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
parts[0].name = 'sails_mesh'
finish('windmill', root, coll)

# ----------------------------------------------------------------- ship
# Fluyt-like merchant ship, bow toward +X.
root, coll = new_asset('ship')
hull = [(-12, -3.5, 1.0), (10, -3.0, 1.0), (16, 0, 1.6), (10, 3.0, 1.0), (-12, 3.5, 1.0),
        (-10, -2.2, -1.5), (9, -1.8, -1.5), (13, 0, -0.8), (9, 1.8, -1.5), (-10, 2.2, -1.5),
        (-13, -3.0, 6.0), (-13, 3.0, 6.0)]
mesh_obj('hull', hull, [(0, 1, 2, 3, 4), (0, 5, 6, 1), (1, 6, 7, 2), (2, 7, 8, 3), (3, 8, 9, 4),
                        (4, 9, 5, 0), (9, 8, 7, 6, 5), (0, 4, 11, 10)], WOOD(), parent=root)
box('stern', 4, 7, 3, WOOD(), x=-10.5, z=1.0, parent=root)
for i, (mx, mh) in enumerate(((-6, 20), (3, 26), (11, 16))):
    cylinder('mast%d' % i, 0.35, mh, WOOD(), x=mx, z=1, seg=6, parent=root)
    for j in range(2):
        box('sail%d_%d' % (i, j), 0.2, 8 - j * 2, mh * 0.28, CLOTH(), x=mx + 0.4, z=1 + mh * (0.25 + j * 0.35), parent=root)
finish('ship', root, coll)

# ----------------------------------------------------------------- boat
root, coll = new_asset('boat')
hull = [(-6, -1.8, 0.8), (5, -1.6, 0.8), (7, 0, 1.0), (5, 1.6, 0.8), (-6, 1.8, 0.8),
        (-5.5, -1.2, -0.6), (5, -1.0, -0.6), (5, 1.0, -0.6), (-5.5, 1.2, -0.6)]
mesh_obj('hull', hull, [(0, 1, 2, 3, 4), (0, 5, 6, 1), (1, 6, 2), (2, 6, 7), (2, 7, 3), (3, 7, 8, 4),
                        (4, 8, 5, 0), (8, 7, 6, 5)], WOOD(), parent=root)
cylinder('mast', 0.2, 9, WOOD(), z=0.8, seg=6, parent=root)
box('sail', 0.15, 0.2, 6, CLOTH(), x=0.0, z=2.5, parent=root)
mesh_obj('sail_tri', [(0.3, 0, 2.5), (0.3, 0, 9.5), (-4.5, 0, 2.5)], [(0, 1, 2)], CLOTH(), parent=root)
finish('boat', root, coll)

# ----------------------------------------------------------------- tree
root, coll = new_asset('tree')
cylinder('trunk', 0.25, 2.5, WOOD(), seg=6, parent=root)
ico('crown', 2.4, LEAF(), z=4.2, parent=root)
finish('tree', root, coll)

# ----------------------------------------------------------------- lindens
# Low-poly lindens (lindebomen) along the quays and streets: a straight trunk
# and a dense egg-shaped crown from about a third of the height. The crown is
# one closed shell with a few broad bulges (leaf clumps) that break its
# outline; the hollows between them and the underside are a darker green.
# Three variants, each seeded, so re-running the script gives the same meshes:
#   linde_a  standard, egg-shaped        linde_b  older, broad and round
#   linde_c  young, slender and pointed
# The crown radius at scale 1 stays near the 2.4 m the map analysis keeps free.

def linden_crown(rnd, zc, hz, r, point, bumps, parent):
    from mathutils import Vector
    clumps = []
    for _ in range(bumps):
        d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1) * 0.8 + 0.1)).normalized()
        clumps.append((d, rnd.uniform(0.14, 0.26), rnd.uniform(0.28, 0.42)))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    swell = {}
    for v in bm.verts:
        u = v.co.normalized()
        k = 0.86 + rnd.uniform(-0.04, 0.04)
        for d, amp, w in clumps:
            k += amp * math.exp(-(u.angle(d) / w) ** 2)
        swell[v.index] = k
        x, y, z = u * k
        f = 1 - point * max(0.0, u.z) ** 2       # narrower towards the top
        if z < 0:
            z *= 0.75                            # fuller, flatter underside
        v.co = (x * r * f, y * r * f, zc + z * hz)
    bm.verts.index_update()
    for face in bm.faces:
        k = sum(swell[v.index] for v in face.verts) / len(face.verts)
        low = face.calc_center_median().z < zc - 0.45 * hz
        face.material_index = 1 if low or k < 0.93 else 0
    me = bpy.data.meshes.new('crown')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('crown', me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(FOLIAGE())
    ob.data.materials.append(FOLIAGE_DARK())
    ob.parent = parent
    return ob


def linden(name, seed, height, bottom, r, point, bumps):
    rnd = random.Random(seed)
    root, coll = new_asset(name)
    zc = (bottom + height) / 2
    hz = (height - bottom) / 2
    rod('trunk', (0, 0, 0), (0, 0, bottom + 0.6 * (height - bottom)), 0.24, BARK(), seg=6, r1=0.12, parent=root)
    # two limbs forking up into the crown
    for i in range(2):
        a = rnd.uniform(0, 2 * math.pi) + i * math.pi
        z0 = bottom - 0.3 + 0.6 * i
        rod('limb%d' % i, (0, 0, z0), (math.cos(a) * r * 0.35, math.sin(a) * r * 0.35, z0 + hz * 0.9),
            0.09, BARK(), seg=5, r1=0.05, parent=root)
    linden_crown(rnd, zc, hz, r, point, bumps, root)
    finish(name, root, coll)


linden('linde_a', 11, height=10.8, bottom=2.9, r=2.5, point=0.5, bumps=16)
linden('linde_b', 23, height=10.5, bottom=2.6, r=3.0, point=0.12, bumps=18)
linden('linde_c', 37, height=8.0, bottom=2.3, r=1.8, point=0.45, bumps=12)

# ----------------------------------------------------------------- bridge
# Arched brick bridge (like the ones on Blaeu's plan): a 10 m opening plus a
# 1 m landing on each bank, 12 m along X in all, 6 m wide (Y). The origin is
# at bank (quay) level, the arch reaches down to the water 2 m below. The
# scene scales X to the water width + 2 m and Y to the deck width.
BR_L, BR_OPEN, BR_W, BR_DOWN = 12.0, 10.0, 6.0, 2.2



def deck_z(x):
    """Hump of the roadway: 0.15 m at the landings, 1.4 m at the crown."""
    return 0.15 + 1.25 * (1 - (x / (BR_L / 2)) ** 2)


root, coll = new_asset('bridge')
half_open = BR_OPEN / 2
spring, apex = -1.5, 0.65
arch = [(x, spring + (apex - spring) * math.sqrt(max(0.0, 1 - (x / half_open) ** 2)))
        for x in [half_open * (-1 + 2 * i / 16) for i in range(1, 16)]]
top = [(x, deck_z(x)) for x in [BR_L / 2 * (1 - 2 * i / 16) for i in range(17)]]
body = ([(-BR_L / 2, -BR_DOWN), (-half_open, -BR_DOWN), (-half_open, spring)] + arch
        + [(half_open, spring), (half_open, -BR_DOWN), (BR_L / 2, -BR_DOWN)] + top)
profile_extrude('arch', body, -BR_W / 2, BR_W / 2, BRICK(), parent=root)
# parapets follow the hump; stone copings
xs = [BR_L / 2 * (-1 + 2 * i / 16) for i in range(17)]
for sy in (-1, 1):
    y = sy * (BR_W / 2 - 0.2)
    wall = [(x, deck_z(x) - 0.05) for x in xs] + [(x, deck_z(x) + 0.85) for x in reversed(xs)]
    profile_extrude('parapet%d' % sy, wall, y - 0.2, y + 0.2, BRICK(), parent=root)
    cap = [(x, deck_z(x) + 0.85) for x in xs] + [(x, deck_z(x) + 1.0) for x in reversed(xs)]
    profile_extrude('coping%d' % sy, cap, y - 0.25, y + 0.25, STONE(), parent=root)
# roadway: a stone strip just above the brick top
road = [(x, deck_z(x) - 0.1) for x in xs] + [(x, deck_z(x) + 0.03) for x in reversed(xs)]
profile_extrude('roadway', road, -BR_W / 2 + 0.4, BR_W / 2 - 0.4, STONE(), parent=root)
finish('bridge', root, coll)


def lay_out_for_editing():
    """Spread the asset roots over a grid (after export, so the GLBs keep their
    origin) and add a name label in front of each one."""
    from mathutils import Vector
    rows = [
        ['house_a', 'house_b', 'house_c', 'tree', 'linde_a', 'linde_b', 'linde_c'],
        ['gate', 'tower', 'wall_segment', 'bridge', 'windmill'],
        ['townhall', 'ship', 'boat'],
        ['church'],
    ]
    labels = bpy.data.collections.new('labels')
    bpy.context.scene.collection.children.link(labels)
    bpy.context.view_layer.update()

    def extent(root):
        lo, hi = Vector((1e9, 1e9)), Vector((-1e9, -1e9))
        for o in [root] + list(root.children_recursive):
            if o.type != 'MESH':
                continue
            for c in o.bound_box:
                w = o.matrix_world @ Vector(c)
                lo.x, lo.y = min(lo.x, w.x), min(lo.y, w.y)
                hi.x, hi.y = max(hi.x, w.x), max(hi.y, w.y)
        return lo, hi

    gap, y = 12.0, 0.0
    for row in rows:
        x, depth = 0.0, 0.0
        for name in row:
            root = bpy.data.objects[name]
            lo, hi = extent(root)
            root.location = (x - lo.x, y - lo.y, 0)
            cu = bpy.data.curves.new('label_' + name, 'FONT')
            cu.body = name
            cu.size = 3.0
            txt = bpy.data.objects.new('label_' + name, cu)
            txt.location = (x, y - 5.0, 0)
            labels.objects.link(txt)
            x += max(hi.x - lo.x, len(name) * 2.2) + gap   # never closer than the label
            depth = max(depth, hi.y - lo.y)
        y += depth + gap + 8.0


if BLEND:
    lay_out_for_editing()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))
    print('saved', BLEND)
print('OK assets')
