#!/usr/bin/env python3
"""Build the read-only viewer locally, or publish it over SSH with --publish."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def publish_target():
    result = subprocess.run(
        ['git', 'config', '--local', '--get', 'gouda.publishTarget'],
        cwd=ROOT, capture_output=True, text=True,
    )
    target = result.stdout.strip()
    if result.returncode or not re.fullmatch(r'[\w][\w.-]*:(?:/[\w-][\w.-]*)+/?', target):
        raise SystemExit('Set gouda.publishTarget in local Git config to SSH_ALIAS:/absolute/path/')
    return target


def digest(out, path):
    return hashlib.sha256((out / path).read_bytes()).hexdigest()[:16]


def versioned_url(out, path):
    return f'./{path}?v={digest(out, path)}'


def build(out, *, local=False):
    scene_path = 'public/data/scene.json'
    source = ROOT / ('public/data/scene.local.json' if local else scene_path)
    if not source.is_file():
        raise SystemExit(f'Missing {source.name}. Save the scene before publishing.')
    files = ['sources.html', 'LICENSE', 'LICENSES/PolyForm-Noncommercial-1.0.0.txt', 'LICENSES/CC-BY-NC-SA-4.0.txt',
             'LICENSES/Octicons.txt', 'src/style.css', 'public/textures/map.jpg',
             'public/data/layout.json', scene_path, 'public/data/terrain.json']
    for pattern in ('src/scene/*.js', 'public/assets/*.glb'):
        matches = sorted(ROOT.glob(pattern))
        if not matches:
            raise FileNotFoundError(pattern)
        files.extend(p.relative_to(ROOT) for p in matches)
    for name in files:
        target = out / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if name in (scene_path, 'public/data/layout.json'):
            data = json.loads((source if name == scene_path else ROOT / name).read_text())
            data['landmarks'] = [lm for lm in data['landmarks'] if lm.get('asset')]
            target.write_text(json.dumps(data, separators=(',', ':')))
        else:
            shutil.copy2(ROOT / name, target)
    # The viewer requests the map and scene early, from src/scene/downloads.js.
    downloads = out / 'src/scene/downloads.js'
    text = downloads.read_text()
    for path in ('public/textures/map.jpg', scene_path):
        if text.count(f"'{path}'") != 1:
            raise ValueError(f'Expected one request for {path} in {downloads.name}')
        text = text.replace(f"'{path}'", f"'{versioned_url(out, path)}'")
    # Stamp every model URL too, so a changed model is never served from a stale cache.
    if text.count('const VERSIONS = {};') != 1:
        raise ValueError(f'Expected one empty VERSIONS in {downloads.name}')
    stamps = {glb.stem: f'?v={digest(out, glb.relative_to(out))}'
              for glb in sorted((out / 'public/assets').glob('*.glb'))}
    text = text.replace('const VERSIONS = {};', f'const VERSIONS = {json.dumps(stamps)};')
    downloads.write_text(text)

    html = (ROOT / 'index.html').read_text()
    html = ''.join(line for line in html.splitlines(True)
                   if 'data-edit' not in line and 'data-debug' not in line)
    lines = []
    skip = False
    for line in (ROOT / 'src/main.js').read_text().splitlines(True):
        if line.strip() in ('// dev-start', '// dev-end'):
            if skip == (line.strip() == '// dev-start'):
                raise ValueError('Unbalanced development markers')
            skip = not skip
        elif not skip and not line.rstrip().endswith('// dev-only'):
            lines.append(line)
    js = ''.join(lines)
    if skip or any(s in js for s in ('./editor/', './debug.js', 'window.gouda', 'startEditor')):
        raise ValueError('Check development markers before publishing')
    (out / 'src/main.js').write_text(js)

    # The host caches JS and CSS as immutable. Resolve nested imports from
    # the fresh HTML so even unchanged modules pick up changed dependencies.
    imports = {f'./{path}': versioned_url(out, path)
               for path in files if str(path).endswith('.js')}
    start = html.index('<script type="importmap">') + len('<script type="importmap">')
    end = html.index('</script>', start)
    config = json.loads(html[start:end])
    config['imports'].update(imports)
    html = html[:start] + json.dumps(config, indent=2) + html[end:]
    html = html.replace('./src/main.js', versioned_url(out, 'src/main.js'))
    html = html.replace('src/style.css', versioned_url(out, 'src/style.css'))
    (out / 'index.html').write_text(html)
    return source


def report_scene(source):
    print(f'Scene source: {source.name}', flush=True)
    draft = source.with_name('scene.local.json')
    if source == draft or not draft.is_file():
        return
    try:
        differs = json.loads(draft.read_text()) != json.loads(source.read_text())
    except (OSError, ValueError):
        print('Warning: Could not compare the local save. Using scene.json.', file=sys.stderr)
        return
    if differs:
        print('Warning: scene.local.json differs from scene.json. Using the shared scene. '
              'Add --local to use the saved editor version instead.', file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--dry-run', action='store_true', help='check files locally without SSH')
    mode.add_argument('--publish', action='store_true', help='upload to the locally configured SSH destination')
    parser.add_argument('--local', action='store_true', help='use the saved editor scene without changing the shared map')
    args = parser.parse_args()
    if args.publish:
        target = publish_target()
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        source = build(out, local=args.local)
        report_scene(source)
        files = sorted(p for p in out.rglob('*') if p.is_file())
        print(f'{len(files)} viewer files', flush=True)
        if args.dry_run:
            for path in files:
                print(path.relative_to(out))
            return
        subprocess.run(['rsync', '-rtcz', '--delay-updates', '--itemize-changes',
                        '--chmod=D755,F644', '-e', 'ssh', tmp + '/', target], check=True)


if __name__ == '__main__':
    main()
