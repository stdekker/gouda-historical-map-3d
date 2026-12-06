"""
Build the raised land surface (streets, quays, plots) from the water mask:
land/water boundary loops -> filled 2D curve with holes -> extruded mesh with
vertical quay walls.  Water stays at y = 0, the land top sits at `height`.

Materials: 'land_top' (gets the map texture in the scene), 'quay' (walls).
"""
import bpy, bmesh
import numpy as np


def _trace(mask):
    """Moore-neighbour trace of the outer boundary of the blob in `mask` -> [(x, y)] cells."""
    ys, xs = np.nonzero(mask)
    i = np.argmin(xs * 100000 + ys)
    start = (int(xs[i]), int(ys[i]))
    nb = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]
    H, W = mask.shape
    pts, cur, back = [start], start, 0
    for _ in range(400000):
        for k in range(8):
            dd = (back + k) % 8
            nx, ny = cur[0] + nb[dd][0], cur[1] + nb[dd][1]
            if 0 <= nx < W and 0 <= ny < H and mask[ny, nx]:
                back = (dd + 5) % 8
                cur = (nx, ny)
                break
        else:
            break
        if cur == start:
            break
        pts.append(cur)
    return pts


def _dp(p, eps):
    if len(p) < 3:
        return list(p)
    a, b = np.array(p[0], float), np.array(p[-1], float)
    ab = b - a
    L = np.hypot(*ab) or 1.0
    q = np.array(p[1:-1], float) - a
    d = np.abs(ab[0] * q[:, 1] - ab[1] * q[:, 0]) / L
    i = int(np.argmax(d)) + 1
    if d[i - 1] > eps:
        return _dp(p[:i + 1], eps)[:-1] + _dp(p[i:], eps)
    return [p[0], p[-1]]


def _simplify_closed(pts, eps):
    if len(pts) < 8:
        return pts
    h = len(pts) // 2
    return _dp(pts[:h + 1], eps)[:-1] + _dp(pts[h:] + [pts[0]], eps)[:-1]


def _chaikin(pts):
    out = []
    n = len(pts)
    for i in range(n):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % n]
        out += [(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1), (0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1)]
    return out


def boundary_loops(water, components, min_island=60, eps=0.7):
    """Closed loops (cell coords) separating land from water, nested for even-odd fill."""
    w = np.pad(water, 1, constant_values=False)          # land border all round
    # drop tiny land islands (they become water)
    lab, sz = components(~w)
    tiny = np.flatnonzero((sz < min_island))
    w |= np.isin(lab, tiny[tiny > 0])
    loops = []
    lab_w, sz_w = components(w)
    for k in range(1, len(sz_w)):
        loops.append(_trace(lab_w == k))
    lab_l, sz_l = components(~w)
    edge = set(np.unique(np.concatenate([lab_l[0], lab_l[-1], lab_l[:, 0], lab_l[:, -1]])))
    for k in range(1, len(sz_l)):
        if k not in edge:                                 # islands inside water
            loops.append(_trace(lab_l == k))
    out = []
    for lp in loops:
        lp = _simplify_closed(lp, eps)
        if len(lp) >= 4:
            out.append([(x - 1, y - 1) for (x, y) in _chaikin(lp)])   # undo padding
    return out


def build_land(loops, frame_rect, to_world, height, path):
    """loops/frame_rect in cell coords; to_world(cx, cy) -> (x, z) metres. Exports a GLB."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    cu = bpy.data.curves.new('land_curve', 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    cu.extrude = height / 2
    cu.resolution_u = 1

    def add(loop):
        sp = cu.splines.new('POLY')
        sp.points.add(len(loop) - 1)
        for i, (cx, cy) in enumerate(loop):
            x, z = to_world(cx, cy)
            sp.points[i].co = (x, -z, 0.0, 1.0)            # Blender Y = -world Z
        sp.use_cyclic_u = True

    x0, y0, x1, y1 = frame_rect
    add([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
    for lp in loops:
        add(lp)
    cob = bpy.data.objects.new('land_curve', cu)
    bpy.context.scene.collection.objects.link(cob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(cob.evaluated_get(dg))
    bpy.data.objects.remove(cob)

    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, height / 2))
    bm.normal_update()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.5], context='FACES')
    for f in bm.faces:
        f.material_index = 0 if f.normal.z > 0.5 else 1
    bm.to_mesh(me)
    bm.free()

    for name, rgb in (('land_top', (0.55, 0.47, 0.33)), ('quay', (0.33, 0.16, 0.09))):
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*rgb, 1)
        me.materials.append(m)
    ob = bpy.data.objects.new('land', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_animations=False)
    return len(me.polygons)
