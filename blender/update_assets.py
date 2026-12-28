#!/usr/bin/env python3
"""Export saved models with ./blender/update_assets.py [asset ...].

Houses, walls, gates, bridges, boats and the windmill get ambient occlusion
baked into a texture on their own UV set, exported as the glTF occlusion map
(the viewer applies it to sky light and ambient only). See NO_AO for the rest.
"""
import math
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

if __name__ == '__main__' and 'bpy' not in sys.modules:
    script = Path(__file__).resolve()
    runner = script.with_name('run.sh')
    os.execv(runner, [runner, script, *sys.argv[1:]])

import bmesh
import bpy

# Trees, and the detailed landmarks: thousands of small faces leave islands a
# few texels wide in an atlas of any size worth downloading.
NO_AO = {'tree', 'linde_a', 'linde_b', 'linde_c', 'church', 'gasthuis', 'townhall'}
AO_DISTANCE = 3.0          # metres: eaves, corners, alleys and the ground within reach
AO_SAMPLES = 128
AO_TEXELS = 10             # per metre of surface, before packing
AO_UV = 'AO'


def ao_size(meshes):
    area = 0
    for o in meshes:
        s = o.matrix_world.to_scale()
        stretch = (abs(s.x * s.y) + abs(s.y * s.z) + abs(s.z * s.x)) / 3
        area += sum(p.area for p in o.data.polygons) * stretch
    side = math.sqrt(max(area, 1)) * AO_TEXELS * 1.4
    return min(1024, max(256, 2 ** math.ceil(math.log2(side))))


def gltf_output():
    """The node group the glTF exporter reads extra outputs, like occlusion, from."""
    group = bpy.data.node_groups.get('glTF Material Output')
    if group is None:
        group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return group


def unwrap_together(meshes):
    """One UV atlas for all meshes, at one texel density.

    Unwraps a merged copy in world space, then copies each face's UVs back.
    (Multi-object edit mode left some objects out in background mode.)
    """
    bm = bmesh.new()
    owners = []
    for o in meshes:
        copy = o.data.copy()
        copy.transform(o.matrix_world)
        bm.from_mesh(copy)
        owners += [(o, p.index) for p in copy.polygons]
        bpy.data.meshes.remove(copy)
    merged = bpy.data.meshes.new('ao_atlas')
    bm.to_mesh(merged)
    bm.free()
    merged.uv_layers.new(name=AO_UV)
    atlas = bpy.data.objects.new('ao_atlas', merged)
    bpy.context.scene.collection.objects.link(atlas)
    for o in bpy.context.scene.objects:
        o.select_set(o is atlas)
    bpy.context.view_layer.objects.active = atlas
    with bpy.context.temp_override(active_object=atlas, object=atlas,
                                   selected_objects=[atlas], selected_editable_objects=[atlas]):
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006,
                                 area_weight=1.0, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    if len(merged.polygons) != len(owners):
        raise RuntimeError('UV atlas lost faces')
    source = merged.uv_layers[AO_UV].data
    for poly, (o, index) in zip(merged.polygons, owners):
        target = o.data.polygons[index]
        uv = o.data.uv_layers[AO_UV].data
        for a, b in zip(poly.loop_indices, target.loop_indices):
            uv[b].uv = source[a].uv
    bpy.data.objects.remove(atlas, do_unlink=True)
    bpy.data.meshes.remove(merged)


def bake_ao(name, ground_level=0):
    """Unwrap every mesh into one atlas, bake AO into it and hook it up for export.

    ground_level is the height of the ground that shades the foot of the model:
    lower it, with a custom property 'ao_ground' on the root, for a model standing in water.
    """
    scene = bpy.context.scene
    view_layer = bpy.context.view_layer
    meshes = [o for o in scene.objects if o.type == 'MESH']
    for o in meshes:
        if any(not slot.material for slot in o.material_slots) or not o.material_slots:
            raise ValueError(f"{name}: {o.name} has a face without a material")
        o.data.uv_layers.new(name=AO_UV)
        o.data.uv_layers.active = o.data.uv_layers[AO_UV]
    unwrap_together(meshes)
    for o in meshes:
        o.select_set(True)
    view_layer.objects.active = meshes[0]

    size = ao_size(meshes)
    image = bpy.data.images.new(f'{name}_ao', size, size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.generated_color = (1, 1, 1, 1)
    materials = {slot.material for o in meshes for slot in o.material_slots}
    for m in materials:
        m.use_nodes = True
        nodes = m.node_tree.nodes
        uv = nodes.new('ShaderNodeUVMap')
        uv.uv_map = AO_UV
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.interpolation = 'Linear'
        m.node_tree.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        nodes.active = tex                 # the bake writes into the active image node

    plane = bpy.data.meshes.new('ao_ground')
    z = ground_level
    plane.from_pydata([(-300, -300, z), (300, -300, z), (300, 300, z), (-300, 300, z)], [], [(0, 1, 2, 3)])
    ground = bpy.data.objects.new('ao_ground', plane)
    scene.collection.objects.link(ground)

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = AO_SAMPLES
    if scene.world is None:
        scene.world = bpy.data.worlds.new('World')
    scene.world.light_settings.distance = AO_DISTANCE
    scene.render.bake.target = 'IMAGE_TEXTURES'
    # Keep the white background: texels between islands mean "no occlusion",
    # so the small mip levels seen from afar don't darken whole buildings.
    scene.render.bake.margin = 12
    with bpy.context.temp_override(active_object=meshes[0], object=meshes[0],
                                   selected_objects=meshes, selected_editable_objects=meshes):
        bpy.ops.object.bake(type='AO', target='IMAGE_TEXTURES', margin=12, use_clear=False)
    bpy.data.objects.remove(ground, do_unlink=True)
    bpy.data.meshes.remove(plane)
    image.pack()

    output = gltf_output()
    for m in materials:
        nodes = m.node_tree.nodes
        tex = nodes.active
        split = nodes.new('ShaderNodeSeparateColor')
        group = nodes.new('ShaderNodeGroup')
        group.node_tree = output
        m.node_tree.links.new(tex.outputs['Color'], split.inputs['Color'])
        m.node_tree.links.new(split.outputs['Red'], group.inputs['Occlusion'])
    return size


def export(source, target):
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False)
    root = bpy.context.scene.objects.get(source.stem)
    if root is None or root.parent is not None:
        raise ValueError(f"{source.name} needs a top-level object named {source.stem}")
    root.location = (0, 0, 0)
    bpy.context.view_layer.update()
    if not any(obj.type == 'MESH' for obj in bpy.context.scene.objects):
        raise ValueError(f"No meshes in {source.name}")
    if source.stem not in NO_AO:
        print(f"{source.stem}: baked {bake_ao(source.stem, root.get('ao_ground', 0))} px ambient occlusion")
    result = bpy.ops.export_scene.gltf(
        filepath=str(target), export_format='GLB', use_active_scene=True,
        export_apply=True, export_yup=True, export_animations=False,
        export_image_format='JPEG', export_jpeg_quality=85,
    )
    if 'FINISHED' not in result:
        raise RuntimeError(f"Export failed for {source.name}")


def update(names):
    base = Path(__file__).parent
    sources = {p.stem: p for p in sorted((base / 'assets').glob('*.blend'))}
    if not sources or set(names) - sources.keys():
        raise ValueError(f"Available assets: {', '.join(sources)}")
    output = base.parent / 'public' / 'assets'
    output.mkdir(parents=True, exist_ok=True)
    # Finish every export before publishing any changes.
    with TemporaryDirectory(dir=output) as temp:
        targets = [Path(temp) / f'{name}.glb' for name in names or sources]
        for target in targets:
            export(sources[target.stem], target)
        changed = 0
        for target in targets:
            dest = output / target.name
            if not dest.exists() or dest.read_bytes() != target.read_bytes():
                target.replace(dest)
                changed += 1
        print(f"Exported {len(targets)} assets, updated {changed} GLBs")


if __name__ == '__main__':
    update(set(sys.argv[sys.argv.index('--') + 1:]) if '--' in sys.argv else set())
