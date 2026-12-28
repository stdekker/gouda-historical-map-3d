import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import unquote

from tools import publish


class ViewerCacheTest(unittest.TestCase):
    def test_local_scene_is_opt_in_and_changes_the_viewer_url(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / 'public/data'
            data.mkdir(parents=True)
            for name in ('LICENSE', 'LICENSES', 'index.html', 'sources.html', 'src', 'public/assets',
                         'public/textures', 'public/data/terrain.json', 'public/data/layout.json'):
                (root / name).symlink_to(publish.ROOT / name)
            shared = data / 'scene.json'
            local = data / 'scene.local.json'
            shared.write_text('{"landmarks":[],"rows":[1]}')
            out = root / 'viewer'
            with patch.object(publish, 'ROOT', root):
                with self.assertRaises(SystemExit):
                    publish.build(out, local=True)
                local.write_text('{"landmarks":[{"asset":null}],"rows":[2]}')
                self.assertEqual(publish.build(out), shared)
                downloads = publish.versioned_url(out, 'src/scene/downloads.js')
                self.assertEqual(publish.build(out, local=True), local)
                self.assertEqual(json.loads((out / 'public/data/scene.json').read_text()),
                                 {'landmarks': [], 'rows': [2]})
                self.assertFalse((out / 'public/data/scene.local.json').exists())
                self.assertIn(publish.versioned_url(out, 'public/data/scene.json'),
                              (out / 'src/scene/downloads.js').read_text())
                self.assertNotEqual(downloads, publish.versioned_url(out, 'src/scene/downloads.js'))
                self.assertIn(publish.versioned_url(out, 'src/scene/downloads.js'), (out / 'index.html').read_text())
                self.assertEqual(json.loads(shared.read_text())['rows'], [1])

    def test_nested_change_refreshes_import_without_changing_entry_point(self):
        with TemporaryDirectory() as tmp:
            out = Path(tmp)
            publish.build(out)
            html = (out / 'index.html').read_text()
            self.assertIn("import('./src/main.js?v=", html)
            self.assertIn('src/style.css?v=', html)
            self.assertIn('public/textures/map.jpg?v=', (out / 'src/scene/downloads.js').read_text())

            def imports():
                content = (out / 'index.html').read_text()
                config = content.split('<script type="importmap">')[1].split('</script>')[0]
                return json.loads(config)['imports']

            before = imports()
            entry = publish.versioned_url(out, 'src/main.js')
            copy = publish.shutil.copy2

            def changed_copy(source, target):
                copy(source, target)
                if target.name == 'build.js':
                    target.write_text(target.read_text() + '\n// new version\n')

            with patch.object(publish.shutil, 'copy2', changed_copy):
                publish.build(out)
            after = imports()
            self.assertEqual(entry, publish.versioned_url(out, 'src/main.js'))
            self.assertEqual([key for key in before if before[key] != after[key]],
                             ['./src/scene/build.js'])

    def test_changed_model_gets_a_new_url(self):
        with TemporaryDirectory() as tmp:
            out = Path(tmp)

            def stamps():
                text = (out / 'src/scene/downloads.js').read_text()
                return json.loads(text.split('const VERSIONS = ')[1].split(';')[0])

            publish.build(out)
            before = stamps()
            self.assertEqual(before['church'], '?v=' + publish.digest(out, 'public/assets/church.glb'))
            copy = publish.shutil.copy2

            def changed_copy(source, target):
                copy(source, target)
                if target.name == 'church.glb':
                    target.write_bytes(target.read_bytes() + b'\0')

            with patch.object(publish.shutil, 'copy2', changed_copy):
                publish.build(out)
            after = stamps()
            self.assertEqual([name for name in before if before[name] != after[name]], ['church'])

    def test_sources_page_is_published_and_its_links_work(self):
        with TemporaryDirectory() as tmp:
            out = Path(tmp)
            publish.build(out)
            page = (out / 'sources.html').read_text()
            self.assertIn('href="sources.html"', (out / 'index.html').read_text())
            names = {lm['name'] for lm in json.loads((out / 'public/data/scene.json').read_text())['landmarks']}
            linked = [unquote(name) for name in re.findall(r'href="\./#([^"]+)"', page)]
            self.assertTrue(linked)
            self.assertLessEqual(set(linked), names)
            self.assertLessEqual(set(re.findall(r'href="#([^"]+)"', page)), set(re.findall(r' id="([^"]+)"', page)))
