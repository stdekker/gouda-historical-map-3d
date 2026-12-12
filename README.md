# Gouda ca. 1650 in Three.js

Explore Gouda’s canals, streets and landmarks in an interactive 3D reconstruction
based on [Joan Blaeu’s public-domain town plan](https://commons.wikimedia.org/wiki/File:Plattegrond_van_de_stad_Gouda_binnen_de_singels,_ca._1650..jpg).
Building locations are approximate because Blaeu drew the city from a bird’s-eye view.

## License and contributions

- **Software** uses [PolyForm Noncommercial 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.txt).
- **Original models, artwork, scene data and documentation** use
  [CC BY-NC-SA 4.0](LICENSES/CC-BY-NC-SA-4.0.txt). Credit the creators, identify
  changes and share adaptations under the same or a compatible license.

Contributions are welcome under the license for the files you contribute to.
See [LICENSE](LICENSE) for attribution, third-party materials and commercial permissions.

## Run it

From the project directory, start the local server with Python 3.

```bash
python3 tools/serve.py
```

Open [the city overview](http://localhost:8765/) or go straight to [St. Janskerk](http://localhost:8765/#St.%20Janskerk).

## Explore and edit

- Toggle layers and adjust **Map transparency** to compare the city with Blaeu’s map.
- Choose **Go to** to visit a landmark, or change the time to see the city after dark.
- Open [Edit scene](http://localhost:8765/?edit) to change the map. **Save** writes
  to `public/data/scene.local.json`, which Git ignores.

To contribute your saved map, run `python3 tools/serve.py --share` and review
`git diff -- public/data/scene.json` before committing. Publishing uses this shared map by default.
Use `python3 tools/publish.py --publish --local` to publish your saved editor map without changing the shared file.

## Further reading

- [Editing the city](docs/guide.md#editor)
- [Updating Blender assets](docs/guide.md#iterating)
- [Publishing the read-only viewer](docs/guide.md#publish-the-read-only-viewer)
- [How the reconstruction works](docs/guide.md#how-it-is-built) and [known limitations](docs/guide.md#known-limitations)
