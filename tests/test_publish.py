import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import publish


class ViewerCacheTest(unittest.TestCase):
    def test_nested_change_refreshes_import_without_changing_entry_point(self):
        with TemporaryDirectory() as tmp:
            out = Path(tmp)
            publish.build(out)
            html = (out / 'index.html').read_text()
            self.assertIn("import('./src/main.js?v=", html)
            self.assertIn('src/style.css?v=', html)
            self.assertIn('public/textures/map.jpg?v=', (out / 'src/main.js').read_text())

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
