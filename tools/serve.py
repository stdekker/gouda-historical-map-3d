#!/usr/bin/env python3
"""
Local dev server for the Gouda scene: serves the project folder and lets the
in-browser editor save public/data/scene.local.json.

    python3 tools/serve.py            # http://127.0.0.1:8765/
    python3 tools/serve.py --port 9000
    python3 tools/serve.py --share    # prepare the saved local map for Git

API
  GET  /api/ping   -> {"save": true}
  PUT  /api/scene  body: scene JSON. The previous local scene is copied to
                   public/data/history/scene-<timestamp>.json (the newest 50
                   are kept), then the new file is written atomically.

Binds to 127.0.0.1 only: anyone who can reach the port can overwrite the scene.
"""
import argparse
import json
import os
import re
import shutil
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DATA = os.path.join(ROOT, 'public', 'data')
SHARED = os.path.join(DATA, 'scene.json')
SCENE = os.path.join(DATA, 'scene.local.json')
HISTORY = os.path.join(DATA, 'history')
KEEP = 50
MAX_BYTES = 20 * 1024 * 1024
KINDS = ('walls', 'canals', 'rivers', 'roads', 'rows', 'houses', 'bridges', 'landmarks', 'gardens', 'trees')


def validate(scene):
    if not isinstance(scene, dict):
        return 'not an object'
    if scene.get('version') != 1:
        return 'unknown version %r' % scene.get('version')
    for kind in KINDS:
        items = scene.get(kind, [])     # kinds added later may be missing from older pages
        if not isinstance(items, list):
            return '%s is not a list' % kind
        ids = [it.get('id') for it in items if isinstance(it, dict)]
        if len(ids) != len(items):
            return '%s holds a non-object' % kind
        if len(set(ids)) != len(ids):
            return 'duplicate id in %s' % kind
    return None


NUMBERS = re.compile(r'\[[-\d\s,.eE+]*\]')


def dumps(scene):
    """Indented JSON with number arrays ([x, z], sizes) kept on one line."""
    text = json.dumps(scene, indent=1, ensure_ascii=False)
    return NUMBERS.sub(lambda m: re.sub(r'\s+', ' ', m.group(0)).replace('[ ', '[').replace(' ]', ']'), text) + '\n'


def backup():
    if not os.path.exists(SCENE):
        return None
    os.makedirs(HISTORY, exist_ok=True)
    stamp = time.strftime('%Y%m%d-%H%M%S') + '-%03d' % (int(time.time() * 1000) % 1000)
    dest = os.path.join(HISTORY, 'scene-%s.json' % stamp)
    shutil.copy2(SCENE, dest)
    old = sorted(f for f in os.listdir(HISTORY) if f.startswith('scene-') and f.endswith('.json'))
    for f in old[:-KEEP]:
        os.remove(os.path.join(HISTORY, f))
    return os.path.relpath(dest, ROOT)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # always fetch fresh data and code while developing
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/public/data/scene.json' and os.path.isfile(SCENE):
            self.send_response(302)
            self.send_header('Location', '/public/data/scene.local.json')
            self.end_headers()
            return
        if self.path == '/api/ping':
            return self._json(200, {'save': True})
        return super().do_GET()

    def do_PUT(self):
        if self.path != '/api/scene':
            return self._json(404, {'error': 'not found'})
        # browsers send Origin on cross-site requests; only accept our own page
        origin = self.headers.get('Origin')
        host = self.headers.get('Host', '')
        if origin and origin not in ('http://%s' % host,):
            return self._json(403, {'error': 'cross-origin save refused'})
        length = int(self.headers.get('Content-Length') or 0)
        if not 0 < length <= MAX_BYTES:
            return self._json(413, {'error': 'body missing or too large'})
        try:
            scene = json.loads(self.rfile.read(length))
        except ValueError as e:
            return self._json(400, {'error': 'invalid JSON: %s' % e})
        err = validate(scene)
        if err:
            return self._json(400, {'error': err})
        os.makedirs(DATA, exist_ok=True)
        saved_backup = backup()
        tmp = SCENE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(dumps(scene))
        os.replace(tmp, SCENE)
        self.log_message('saved scene.local.json (backup %s)', saved_backup)
        return self._json(200, {'ok': True, 'backup': saved_backup, 'savedAt': time.time()})


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--port', type=int, default=8765)
    ap.add_argument('--bind', default='127.0.0.1')
    ap.add_argument('--share', action='store_true', help='copy the saved local scene into the Git version and exit')
    a = ap.parse_args()
    if a.share:
        if not os.path.isfile(SCENE):
            ap.error('Save a local scene first.')
        with open(SCENE, encoding='utf-8') as f:
            scene = json.load(f)
        err = validate(scene)
        if err:
            ap.error(err)
        with open(SHARED + '.tmp', 'w', encoding='utf-8') as f:
            f.write(dumps(scene))
        os.replace(SHARED + '.tmp', SHARED)
        print('Updated public/data/scene.json. Review with git diff -- public/data/scene.json')
        return
    httpd = ThreadingHTTPServer((a.bind, a.port), partial(Handler, directory=ROOT))
    print('Serving %s at http://%s:%d/  (editor saves enabled)' % (ROOT, a.bind, a.port), flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == '__main__':
    main()
