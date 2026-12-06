# Gouda ca. 1650 in Three.js

A 3D placeholder model of Gouda inside the singels (the town moat), built on Joan Blaeu's town plan of about 1650 ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Plattegrond_van_de_stad_Gouda_binnen_de_singels,_ca._1650..jpg), public domain).

## Run it

GLB and JSON files can't load from `file://`, so serve the project folder over HTTP. The project's own server also lets the editor save:

```bash
python3 tools/serve.py
```

Then open http://localhost:8765/. To start at a landmark, add its name after `#`, for example `index.html#St.%20Janskerk`.

Any static server works for viewing (`python3 -m http.server 8765`). There, the editor's Save downloads `scene.json` instead of writing it.

## Editor

Click **Edit scene** in the panel, or open `index.html?edit`. A tool bar appears at the top and an editor panel on the right. Overlays show every editable item:
- walls: yellow;
- canals: blue, with their banks;
- natural water: cyan;
- roads: cream;
- house rows: green, with ticks on the side where the houses stand;
- bridges: orange;
- landmarks: magenta, or lilac for placeholders.

| Key | Tool | What it does |
| --- | --- | --- |
| V | Select | Click an item to select it and show its properties. |
| W | Wall | Draw a city wall. Towers are added along it every *Tower every* metres, except inside landmark footprints (the gates). |
| C | Canal | Draw a dug canal. The land, quays and water rebuild from it. |
| R | Road | Draw a road. Houses and trees on it are removed; it only shows on land. |
| H | House row | Draw a facade line. Houses fill it on the right of the drawing direction, gables facing the line. |
| B | Bridge | Click on a canal. The bridge snaps across it and spans its width. |
| L | Landmark | Click to place a placeholder landmark (see below). |
| T | Top view | Switch between a top-down and an oblique camera. |

Drawing a line:
- click to add points; they snap to existing vertices within 4 m (hold Alt to place freely);
- Enter or double-click finishes; Backspace removes the last point; Esc cancels;
- dragging still pans the map.

Editing:
- With **Select**, drag the white vertex handles to move them. Drag the small blue midpoints to insert a vertex.
- Drag bridges and landmarks by their body (no need to select them first). A bridge dropped on a canal snaps across it again.
- House rows are independent lines: moving or widening a canal does not move its quay rows. Houses that end up in the water drop out, and the old quays keep theirs. To redo a canal's rows, delete them and use *Add house rows on both quays*.
- **Delete** removes the hovered vertex, or else the selected item. `[` and `]` rotate by 5° (with Shift, 15°).
- **Ctrl+Z / Ctrl+Y** undo and redo, up to 100 steps.
- The properties panel edits widths, the wall height and tower spacing, and the bridge span, width and rotation. For house rows it sets the side (or **Flip side**), setback, alley chance, height range, house types and seed (**Reshuffle** re-rolls the row).
- **Add house rows on both quays** (on a selected canal) creates the two quay rows the map analysis would make: 5 m quay street, gables to the water.

Saving:
- **Ctrl+S** or **Save** writes `public/data/scene.json` through `tools/serve.py`. The previous version is kept in `public/data/history/` (the newest 50).
- Unsaved edits are also kept as a draft in the browser. If you leave without saving, the editor offers to restore them next time.
- **More > Reset from map analysis** starts over from `layout.json` (undoable until you reload).

**Placeholder landmarks.** A landmark without a model shows as a lilac block of its *Size* (w × d × h, metres), with a pyramid roof, a mark on its front (+X) face and a dashed label. Its footprint keeps houses away, just like the real landmarks. To fill one in later:
- pick an existing model under *Model* (its footprint size comes from `CLEARANCE` in `blender/landmarks.py` when it has one); or
- add `public/assets/<name>.glb` (conventions under *Assets* below), add `<name>` to `LANDMARK_ASSETS` in `src/main.js`, and pick it.

The *Notes* field is for what should go there.

### scene.json and layout.json

- `public/data/layout.json` is the **map analysis** written by `analyze_map.py`: canal runs, the wall outline, detected bridges, landmark positions, and the houses and trees found on the map.
- `public/data/scene.json` is the **edited scene**. The browser builds the 3D scene from it. It holds walls, canals, rivers, roads, house rows, bridges and landmarks, in world metres `[x, z]`. Rotations are degrees clockwise in the map image.
- **Without a `scene.json`**, the scene is seeded from `layout.json`:
  - each canal-row stretch becomes an editable house row;
  - the canal runs are chained into canal lines;
  - the wide natural water becomes river polygons.
- **The analysis' infill houses** (those away from the canals) are not editable. They stay where the map has them and drop out wherever they would collide with something edited: a road, a row, a canal, a wall, a bridge landing or a landmark.
- **Re-running the analysis** never touches `scene.json`. To take in a new analysis, use *Reset from map analysis*, or delete `scene.json`.

## Debug view

Tick **Debug** in the panel, or open `index.html?debug`. The setting is remembered between visits.

- **Cursor readout**
  - World metres and **source-image pixels**, which are the coordinates `blender/landmarks.py` uses.
  - Whether the cursor is over land, water or a quay wall.
  - The house under the cursor: its layout index, variant, ridge angle, scales, and whether it is in a canal row (and which canal) or infill.
  - The landmark under the cursor, as a ready-to-paste `landmarks.py` line.
  - The nearest canal run, with its width.
- **Copy coordinates:** click (without dragging) to copy the source-pixel coordinates.
- **Overlays**
  - Canal centre lines (red) and the banks implied by each canal's width (cyan).
  - City-wall outline and vertices (yellow).
  - Landmark clearance boxes, +X axes and info labels (magenta).
  - The map frame, and a source-pixel grid every 500 px.
- **Ground** switches between the historic map and the colour classification (`textures/classes.png`): roofs red, gardens green, traced water pale blue, final straightened water blue.
- **Stats:** fps, draw calls, triangles, object counts, and the view centre in source pixels.

**Water & terrain** hides the land, quays, surroundings and water, so you can look at the placed models on their own.

The debug view follows the edited scene. Canal ids, landmark footprints and the house readout (which row a house belongs to, or infill) come from the live model, and the stats show how long the last rebuild took.

## How it is built

```
source/gouda_1650_blaeu.jpg   original scan (7584 x 5622)
blender/
  run.sh                      runs Blender headless from WSL (converts paths)
  analyze_map.py              map  ->  public/data/layout.json, land.glb, textures
  houses.py                   canal-row + infill placement, footprint collisions
  house_specs.py              house dimensions shared by placement and make_assets.py
  land.py                     water mask -> extruded land mesh (quays)
  canals.py                   blobby water -> straight, constant-width canals
  landmarks.py                hand-placed data (edit this to move things)
  make_assets.py              generates the placeholder GLBs
  imgutil.py, crop.py         numpy image helpers; gridded debug crops
  gouda_assets.blend          all assets in one file, for hand editing
public/
  assets/*.glb                one file per asset
  data/layout.json            houses, trees, wall outline, landmarks (metres)
  data/scene.json             the edited scene (written by the editor)
  data/land.glb               Blender-built land (reference only; the scene builds its own)
  textures/map.jpg            map cropped to its frame (ground texture)
  textures/water.png          water mask
  textures/debug.jpg          analysis overlay (check this after re-running)
src/
  main.js, style.css          the Three.js app: setup, loading, layers, camera
  scene/model.js              scene.json schema, ids, seeding from layout.json
  scene/geometry.js           pure 2D maths: footprints, row packing, capsules
  scene/placement.js          houses, trees and towers for a scene (no overlaps)
  scene/build.js              scene model -> three.js (land and water rebuilt live)
  editor/editor.js            the editor: tools, selection, properties, undo, save
  editor/handles.js           editor overlays and handles
  debug.js                    the debug view
tools/serve.py                static server + PUT /api/scene for the editor
tests/geometry.test.mjs       node --test tests/*.test.mjs
```

**Map analysis.** `analyze_map.py` classifies the engraving by colour, using only the numpy that ships with Blender:

- **Roofs:** red pixels. They mark the built-up areas used to place the houses (see *House placement* below).
- **Water:** the hatched blue-grey water has a higher blue/red ratio than the paper. This picks up the singel, the inner canals, the Gouwe and the IJssel. The Markt is masked out because it comes out pale enough to look like water.
- **City wall:** traced along the inner bank of the moat. The outline is found by closing the inner canals inside a coarse polygon through the moat (`MOAT_POLY`).

The legends, cartouches and coats of arms are excluded.

**Straight canals.** The traced water is blobby: facades bite into it and the hatching leaves holes. `canals.py` rebuilds it as dug canals:
1. Thin the mask down to centre lines.
2. Prune short spurs and merge broken pieces.
3. Simplify each canal to a few straight runs (`eps`, about 7 m).
4. Give each canal one constant width and draw it back as straight channels at 2x resolution.

Wide natural water (the IJssel and the Gouwe mouth) keeps its traced shape. `textures/canals_debug.png` compares the traced water (pale), the river areas (mid blue), the new outline (dark) and the centre lines (red).

**House placement** (`houses.py`, dimensions in `house_specs.py`):
1. **Canal rows.** Both quays of every straight canal run get a continuous row of narrow houses, set back behind a 5 m quay street, with an occasional alley. Each gable, with its door and windows (the asset's +X end), faces the water.
   - Inside the walls, a quay is built up if the map shows any roofs within about 20 m. Blaeu's angled view often hides the actual quay fronts.
   - Outside the walls, the map's roof density has to be high.
   - Quays whose bank is the city wall (the singel's inner side) stay empty.
2. **Infill.** The other built-up areas are filled from the map's roofs, densest first. Each house faces outward, toward falling roof density, which is usually the street.
3. **No overlaps.** Every footprint, including the roof overhang plus 5 cm, is tested against all houses, the city wall and its towers, the landmark clearance zones (`CLEARANCE` in `landmarks.py`) and trees. Positions are rounded before the test, so `layout.json` holds exactly what was tested.
4. **Checking.** `textures/houses_debug.png` shows canal rows (green), infill (orange), gable ends (black) and rejected row slots: red for collision, blue for water, grey for no roofs on the map.

**Raised land.** The browser builds the land from the scene's canals and rivers (`src/scene/build.js`):
1. Each canal becomes a strip of its width, using `polygon-clipping`.
2. The strips and river polygons are merged into the water.
3. The land is the map frame minus the water, extruded to `LAND_HEIGHT` (2 m, set in `landmarks.py`).

That gives a land surface with vertical quay walls, while the water stays at 0 m. It is rebuilt live whenever a canal changes. The historic map is projected onto the top of the land. Houses, walls, trees and landmarks stand at land height; boats float at water level. (`land.py` still builds the same thing in Blender, as `data/land.glb`, for reference.)

**House placement in the browser** (`src/scene/placement.js`) uses the same collision rules as `houses.py`:
1. Fixed obstacles first: walls and towers, roads, a street at both ends of every bridge, and landmark footprints.
2. Then the house rows, in order.
3. Then the analysis' infill houses that still fit.
4. Then the trees.

Every house also keeps 2.5 m clear of all water.

**Scale and orientation.** 1 source pixel = 0.35 m (`M_PER_PX`). The world origin is near the Markt. The scene keeps the map's own orientation, so north is roughly up but not exactly.

**Assets.** These are deliberately simple, in metres, with the origin at the base centre and the long axis on +X:
- `house_a/b/c`
- `church` (St. Janskerk), `townhall` (Stadhuis)
- `gate`, `tower`, `wall_segment`
- `windmill`: the sails are a node named `sails`, which the scene spins
- `ship`, `boat`, `tree`
- `bridge`: an arched brick bridge, 12 m along X (a 10 m opening plus 1 m landings), 6 m wide, origin at quay level. The scene stretches it to the water width plus 2 m, and to the deck width.

Houses, trees and the wall are drawn as `InstancedMesh`. Wall and roof colours vary per instance, so the `wall` and `roof` material names matter.

## Iterating

Swap in a better asset by replacing its GLB, keeping the conventions above. You can also edit `make_assets.py` and regenerate:

```bash
blender/run.sh blender/make_assets.py ./public/assets ./blender/gouda_assets.blend
```

In `gouda_assets.blend`, each asset is its own collection with a root empty named after the asset. The assets are laid out in a labelled grid (houses, defences, landmarks, the church), so you can see and edit them all at once. Only the layout is offset; the exported GLBs keep their origin at 0,0,0.

If you edit an asset by hand, export its collection again:
- select the asset's root empty, then File > Export > glTF (.glb), ticking "Selected Objects" and "Apply Modifiers"
- clear the root empty's location first, or the offset ends up in the GLB

Running `make_assets.py` again overwrites the blend file and every GLB.

To move landmarks or change the scale, edit `blender/landmarks.py`, then rebuild the layout:

```bash
blender/run.sh blender/analyze_map.py source/gouda_1650_blaeu.jpg ./public
```

To find pixel coordinates, make a gridded crop of the source. The labels are pixels / 100. The arguments are x0, y0, x1, y1 and the output width:

```bash
blender/run.sh blender/crop.py source/gouda_1650_blaeu.jpg .work/crop.jpg 3500 2000 5000 3200 1000
```

`run.sh` uses the Windows Blender 5.2 install by default. Set `BLENDER=/path/to/blender` to use a different one.

## Known limitations

- Blaeu drew a bird's-eye view, not a true plan, so building positions are approximate. Infill houses follow the map's roofs, not real plots.
- Landmark positions are estimated from crops by eye. Gate and windmill placement in particular is worth checking.
- The water comes from Blaeu's map. It was checked against a separate top-down canal plan of Gouda. The singel, Gouwe, IJssel, the ring canal round the centre and the long harbours to the IJssel all match. Some of the plan's shorter canals, in the western quarter and around the church, are missing or only partly picked up.
- The editor only knows the roads you draw; the rest of the street network is still just the map texture. Only 3 bridges are detected from the map, so most bridges have to be placed by hand.
- Re-packing the seeded rows in the browser gives about 7% fewer canal-row houses than the Blender analysis (943 instead of 1018). The browser also keeps a 2.5 m strip along all water free, where Blender only checked that a house was out of the water.
