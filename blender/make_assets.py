"""
Generate low-detail placeholder assets for the Gouda scene and export each one
as its own GLB, so they can be replaced one by one later.

    blender/run.sh blender/make_assets.py ./public/assets [./blender/gouda_assets.blend]

Conventions (Blender, Z-up; the glTF exporter converts to Y-up):
  * units are metres, origin at the centre of the footprint, on the ground
  * the long axis / ridge of a building runs along +X
  * gates: the road passes through along X; church: tower at -X, choir at +X
  * windmill sails are a separate object named "sails" (rotate around local X)
  * materials are flat colours named after their role (wall, roof, stone...)
"""
import bpy, bmesh, sys, os, math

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


WALL = lambda: mat('wall', srgb('#c9a27e'))
BRICK = lambda: mat('brick', srgb('#9c5a3c'))
ROOF = lambda: mat('roof', srgb('#b3472d'))
SLATE = lambda: mat('slate', srgb('#4a5560'))
STONE = lambda: mat('stone', srgb('#b8b0a0'))
WOOD = lambda: mat('wood', srgb('#6b4a2f'))
CLOTH = lambda: mat('cloth', srgb('#eae2cc'))
LEAF = lambda: mat('leaf', srgb('#4f7a3a'))
WINDOW = lambda: mat('window', srgb('#2b2f36'), 0.3)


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
# Narrow canal houses: gable faces the street (-X/+X ends), ridge along X.
# dimensions are shared with the placement code (collision footprints)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from house_specs import HOUSES, ROOF_OVERHANG
for name, (dx, wy, wh, rh) in HOUSES.items():
    root, coll = new_asset(name)
    prism_gable_wall('body', dx, wy, wh, rh, WALL(), parent=root)
    gable_roof('roof', dx, wy, wh, rh, ROOF(), overhang=ROOF_OVERHANG, parent=root)
    # a door and two window strips on the street gable (+X end)
    box('door', 0.1, 1.2, 2.2, WINDOW(), x=dx / 2 + 0.02, parent=root)
    for i in range(int(wh // 3)):
        box('win%d' % i, 0.1, wy * 0.55, 1.2, WINDOW(), x=dx / 2 + 0.02, z=3.0 + i * 2.8, parent=root)
    finish(name, root, coll)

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
# Stone tower mill (common on Gouda's ramparts); sails face +X.
root, coll = new_asset('windmill')
cylinder('base', 4.2, 12, BRICK(), seg=10, r_top=3.2, parent=root)
gable_roof('cap', 5.5, 6.5, 12, 3.5, WOOD(), parent=root)
hub = bpy.data.objects.new('sails', None)
coll.objects.link(hub)
hub.parent = root
hub.location = (3.6, 0, 13.5)
cyl = cylinder('axle', 0.4, 1.2, WOOD(), seg=6, parent=hub)
cyl.rotation_euler = (0, math.pi / 2, 0)
cyl.location = (-0.6, 0, 0)
blades = []
for i in range(4):
    a = i * math.pi / 2
    b = box('blade%d' % i, 0.15, 1.8, 10.5, CLOTH(), y=0.9, z=0.6, parent=hub)
    b.rotation_euler = (a, 0, 0)
    blades.append(b)
# join the sail parts into one mesh named "sails" under the hub empty
bpy.ops.object.select_all(action='DESELECT')
for o in blades + [cyl]:
    o.select_set(True)
bpy.context.view_layer.objects.active = blades[0]
bpy.ops.object.join()
blades[0].name = 'sails_mesh'
hub.name = 'sails'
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

# ----------------------------------------------------------------- bridge
# Arched brick bridge (like the ones on Blaeu's plan): a 10 m opening plus a
# 1 m landing on each bank, 12 m along X in all, 6 m wide (Y). The origin is
# at bank (quay) level, the arch reaches down to the water 2 m below. The
# scene scales X to the water width + 2 m and Y to the deck width.
BR_L, BR_OPEN, BR_W, BR_DOWN = 12.0, 10.0, 6.0, 2.2


def profile_extrude(name, pts, y0, y1, material, parent=None):
    """Extrude a closed (x, z) profile (counter-clockwise) across y0..y1."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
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
        ['house_a', 'house_b', 'house_c', 'tree'],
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
