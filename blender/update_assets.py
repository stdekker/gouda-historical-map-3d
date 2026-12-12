#!/usr/bin/env python3
"""Export saved models with ./blender/update_assets.py [asset ...]."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

if __name__ == '__main__' and 'bpy' not in sys.modules:
    script = Path(__file__).resolve()
    runner = script.with_name('run.sh')
    os.execv(runner, [runner, script, *sys.argv[1:]])

import bpy


def export(source, target):
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False)
    root = bpy.context.scene.objects.get(source.stem)
    if root is None or root.parent is not None:
        raise ValueError(f"{source.name} needs a top-level object named {source.stem}")
    root.location = (0, 0, 0)
    bpy.context.view_layer.update()
    if not any(obj.type == 'MESH' for obj in bpy.context.scene.objects):
        raise ValueError(f"No meshes in {source.name}")
    result = bpy.ops.export_scene.gltf(
        filepath=str(target), export_format='GLB', use_active_scene=True,
        export_apply=True, export_yup=True, export_animations=False,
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
