# Gouda ca. 1650 project guide

## Publish the read-only viewer
Publishing defaults to the shared `public/data/scene.json` and warns if the editor save differs.
To publish the editor version, save first and add `--local`. This makes the saved scene public
without changing the Git copy. Unsaved browser edits are never included.

Install rsync on both machines and configure an SSH alias
in `~/.ssh/config`. Set the destination once per checkout using your alias and absolute directory.
Git keeps this setting local. Use SSH keys or an agent for authentication.

```bash
git config --local gouda.publishTarget 'SSH_ALIAS:/absolute/path/'
python3 tools/publish.py --dry-run   # list the public files locally
python3 tools/publish.py --publish   # upload changed files
python3 tools/publish.py --dry-run --local   # preview the editor build
python3 tools/publish.py --publish --local   # publish the saved editor scene
```

The viewer includes only landmarks with models. The editor, debug tools, scene history
and Blender sources stay local. The scene and models are downloadable.
Publishing leaves unrelated server files alone.

## Viewer controls

Use **W/S** to move forward or back and **A/D** to move left or right relative to the camera. Hold two keys to move diagonally. Zoom in for slower movement. These keys pan the map in the viewer only. In the editor, **W** selects the Wall tool.

**Layers → Birds** shows four small flocks from sunrise to sunset. Two adjust their routes 3 and 5 seconds after the camera settles. They cross the view on wide loops, usually 18–32 m above ground, climbing over taller landmarks. Two range farther across the city. Birds keep flying when the clock is paused, like the smoke and windmills.

**Layers → Street paving** shows cobbles on drawn roads and along the street side of house rows. The 3.5 m strips along rows are inferred and have no effect on placement. The viewer generates repeating colour and normal maps for cobbles, brickwork and clay roof tiles at startup.

Clouds and their shadows follow the wind even while the clock is paused.

**Graphics → Realism** adds live water reflections with wind-driven ripples. It starts on when the browser reports a hardware renderer with floating-point render targets. Software rendering and hidden adapter details default to off. The switch remembers your choice in this browser. Turn it off to skip the extra rendering pass. The Water layer controls the whole surface separately.

## Editor

Click **Edit scene** in the panel, or open `index.html?edit`. A tool bar appears at the top and an editor panel on the right. Overlays show every editable item:
- walls: yellow;
- canals: blue, with their banks;
- natural water: cyan;
- roads: cream;
- house rows: green, with ticks on the side where the houses stand;
- bridges: orange;
- landmarks: magenta, or lilac for placeholders;
- gardens: yellow-green.

| Key | Tool | What it does |
| --- | --- | --- |
| V | Select | Click an item to select it and show its properties. |
| W | Wall | Draw a city wall. Gaps open automatically at canals, rivers and the city gates. Towers start with automatic spacing. |
| C | Canal | Draw a dug canal. The land, quays and water rebuild from it. |
| R | Road | Draw a road. Houses and trees on it are removed; it only shows on land. |
| H | House row | Draw a facade line. Houses fill it on the right of the drawing direction, gables facing the line. |
| I | House | Click to place a single house. Choose a model, drag to move and use `[` or `]` to rotate. |
| B | Bridge | Click on a canal. The bridge snaps across it and spans its width. |
| L | Landmark | Click to place a placeholder landmark (see below). |
| G | Garden | Click the corners of a garden; Enter or double-click closes it. See *Gardens* below. |
| E | Tree | Click to plant a tree; the tool stays on, so each click plants another. See *Trees* below. |
| T | Top view | Switch between a top-down and an oblique camera. |

Drawing a line:
- click to add points; they snap to existing vertices within 4 m (hold Alt to place freely);
- Enter or double-click finishes; Backspace removes the last point; Esc cancels;
- dragging still pans the map.

Editing:
- With **Select**, drag the white vertex handles to move them. Drag the small blue midpoints to insert a vertex.
- Drag bridges, landmarks and trees by their body (no need to select them first). A bridge dropped on a canal snaps across it again.
- Select a wall and choose **Edit towers**. Drag a square along the wall, click dry wall to add a tower, or select a square and press **Delete**. Small blue squares mark blocked sites. **Done** or **Esc** returns to the wall. The first edit saves manual positions on that wall. **Restore automatic spacing** returns to the spacing rule. Separate tower landmarks can still be moved like other landmarks.
- House rows are independent lines: moving or widening a canal does not move its quay rows. Houses that end up in the water drop out, and the old quays keep theirs. To redo a canal's rows, delete them and use *Add house rows on both quays*.
- **Delete** removes the hovered vertex, or else the selected item. To rotate a landmark or bridge, drag the tip of its pointer line (the line from its centre showing its front), or press `[` and `]` to turn it 5° at a time. Shift snaps the drag to 15° steps, and makes the keys turn 15°.
- **Ctrl+Z / Ctrl+Y** undo and redo, up to 100 steps.
- The properties panel edits widths, the wall height and tower spacing, and the bridge span, width and rotation. For house rows it sets the side (or **Flip side**), setback, alley chance, height range, house types and seed (**Reshuffle** re-rolls the row).
- Row houses vary in depth, width, paint and gable details. The first and last houses on each straight run get side windows. **Alley chance** controls narrow passages with individual gates. These are reconstruction choices, including the dimensions and inferred corners.

  Street references include Vermeer’s [The Little Street](https://www.rijksmuseum.nl/nl/collectie/object/Gezicht-op-huizen-in-Delft-bekend-als-Het-straatje--a7dbf937cbd6f7c30f66f8aca4a0207c) (c. 1658), De Hooch’s [The Courtyard of a House in Delft](https://www.nationalgallery.org.uk/paintings/pieter-de-hooch-the-courtyard-of-a-house-in-delft) (1658) and Berckheyde’s [Amsterdam street corner](https://www.rijksmuseum.nl/nl/collectie/object/Het-Oude-Zijds-Herenlogement-te-Amsterdam--a7b36ab6cea5b5d24461471dfd73e121) (1660–80). Surviving comparisons include Gouda’s [Het Grendeltje](https://www.openmonumentendag.nl/monument/het-grendeltje/) (shop and workshop, altered frontage) and Hoorn’s [Huis Bonck](https://www.hendrickdekeyser.nl/de-huizen/huis-bonck) (1624, merchant’s house).
- **Add house rows on both quays** (on a selected canal) creates the two quay rows the map analysis would make: 5 m quay street, gables to the water.

Saving:
- **Ctrl+S** or **Save** writes `public/data/scene.local.json` through `tools/serve.py`. Git ignores this file and the newest 50 backups in `public/data/history/`.
- The editor server loads your local map when present. A fresh checkout starts from the shared map. To resume from the shared map, move your local file aside and reload.
- **Contribute a map** with `python3 tools/serve.py --share`. This replaces the shared file with your saved local map. Review `git diff -- public/data/scene.json` before committing it. The command does not commit, push or publish.
- Unsaved edits are also kept as a draft in the browser. If you leave without saving, the editor offers to restore them next time.
- **More > Reset from map analysis** starts over from `layout.json` (undoable until you reload).

**Placeholder landmarks.** A landmark without a model shows as a lilac block of its *Size* (w × d × h, metres), with a pyramid roof, a mark on its front (+X) face and a dashed label. Its footprint keeps houses away, just like the real landmarks. To fill one in later:
- pick an existing model under *Model* (its footprint size comes from `CLEARANCE` in `blender/landmarks.py` when it has one); or
- add `public/assets/<name>.glb` (conventions under *Assets* below), add `<name>` to `LANDMARK_ASSETS` in `src/main.js`, and pick it.

The *Notes* field is for what should go there.

**Gardens.** Draw the patchwork gardens between the houses, as Blaeu shows them inside the blocks. A garden is a polygon cut into rows of rectangular plots with sandy paths between them. Each plot gets one of the map's greens or yellows and a pattern (furrows, a parterre cross, orchard dots or plain lawn), and some get a fruit tree. A low hedge runs round the edge. Select a garden by clicking inside it, and drag its corners like any line. Its properties:
- **Plot length** and **depth** in metres (each plot varies around them), and **Path width**;
- **Plot direction:** the plots line up with the garden's longest edge, or type an angle in degrees (clear the field to go back to automatic);
- **Hedge round the garden**, the share of plots with **Fruit trees**, and a **Seed** (**Reshuffle plots** re-rolls the layout and colours).

Canals and rivers cut through a garden: plots, paths and hedge stop at the water, and follow when a canal moves. Infill houses and the trees inside a garden give way to it; drawn house rows, roads and landmarks win over gardens. The **Gardens** checkbox in the panel hides them.

**Trees.** The trees found on the map are ordinary scene items, all lindens (lindebomen). Each is drawn in the editor as a mint octagon round its crown. Click or drag one to move it, press **Delete** to remove it, or plant new ones with **E**. Its properties are **Linden**, the model (a: standard egg-shaped crown, b: old and broad, c: young and slender), and **Size ×** (0.2–3). Seeded trees get a model picked from their id, about half standard and a quarter each of the others, so a tree keeps its model when it is moved. A newly planted tree takes the model last picked in the properties, or a random one. Each linden's green varies a little, fixed by its position. A tree on a house, wall, road, bridge landing or landmark footprint, in the water or inside a garden is left out of the 3D scene; the editor draws it grey with a cross and says why. Fruit trees inside gardens are not separate items: the garden's *Fruit trees* share and *Seed* control them.

### scene.json and layout.json

- `public/data/layout.json` is the **map analysis** written by `analyze_map.py`: canal runs, the wall outline, detected bridges, landmark positions, and the houses and trees found on the map.
- `public/data/scene.json` is the **shared scene**. It holds walls, canals, rivers, roads, house rows, bridges, landmarks, gardens and trees, in world metres `[x, z]`. Rotations are degrees clockwise in the map image.
- **Without a `scene.json`**, the scene is seeded from `layout.json`:
  - each canal-row stretch becomes an editable house row;
  - the canal runs are chained into canal lines;
  - the wide natural water becomes river polygons;
  - the trees found on the map become editable trees. A `scene.json` from before trees were editable has no `trees` list; it gets the map's trees when it loads, and keeps them once saved.
- **Individual houses** are stored in the scene’s `houses` list. A grey crossed outline marks a blocked site. Drag it to a clear spot to restore the house. Older maps start with their existing rows and no individual houses.
- **Re-running the analysis** leaves both maps alone. To take in a new analysis, use *Reset from map analysis*.
- **Wind** is a scene-wide setting: `"wind": { "from": 225, "speed": 5 }`.
  - `from` is the compass direction the wind comes from, with map north (up, -z) as 0°. `speed` is in m/s, from 0 to 15.
  - The *Wind* controls in the side panel change it live. With the editor open, a change counts as an unsaved edit, so Ctrl+S keeps it.
  - The wind carries the chimney smoke and sets the sail speed.
  - Post mills (`windmill` landmarks) turn to face into the wind, slowly, like a real mill being turned. They ignore their stored `rot`.
- **Chimney smoke:** each house GLB marks its flues with empties named `smoke*`. About a third of chimneys smoke now and then, each on its own cycle of burning and going out (roughly 1.5 to 3.5 minutes), so only some smoke at a time. The puffs are animated in one instanced shader (`src/scene/smoke.js`), so they cost no work on the CPU per frame.
- **Day and night:** a full day takes 10 minutes (`DAY_SECONDS` in `src/scene/sun.js`).
  - The *Time* controls in the side panel show the clock. Drag the slider to scrub through the day, and use the button to pause. `?time=21.5` in the URL starts at 21:30.
  - All four faces of St. Janskerk show the same simulated time, updated each minute. To add another tower, register its asset in `src/scene/towerClocks.js` with a local centre, distance from the tower axis, dial radius in metres and face angles in degrees from +Z towards +X. The gold hands and Roman numerals are illustrative.
  - The sun follows a late-spring day at 52°N. It rises about 05:10 and sets about 18:50. A full moon follows the opposite path. The rotating stars are illustrative. The sky, fog, ambient light and smoke colour follow the time of day.
  - **Window lights:** about 60% of houses light their windows. They come on one by one, from about 40 minutes before sunset until well after it, and each brightens over half an hour. Lamps differ a little in brightness. Most go out around 22:00. A few stay lit later and fade slowly, each at its own time, and all are dark by morning light.
  - **Smoke at night:** most hearths are banked between 22:00 and 22:45 and lit again from first light. Only houses with a late light still burning keep their chimney smoking (`hearth()` in `src/scene/sun.js`). Which house does what is fixed by its position. The glow is added to the house `window` material per instance, so the iron wall anchors have their own `iron` material.

## Debug view

Tick **Debug** in the panel, or open `index.html?debug`. The setting is remembered between visits.

- **Cursor readout**
  - World metres and **source-image pixels**, which are the coordinates `blender/landmarks.py` uses.
  - Whether the cursor is over land, water or a quay wall, and the ground height in m NAP (from the 2006 elevation map).
  - The house under the cursor, including its model, angle, scale and individual house or row ID.
  - The landmark under the cursor, as a ready-to-paste `landmarks.py` line.
  - The nearest canal run, with its width.
- **Copy coordinates:** click (without dragging) to copy the source-pixel coordinates.
- **Overlays**
  - Canal centre lines (red) and the banks implied by each canal's width (cyan).
  - City-wall outline and vertices (yellow).
  - Landmark clearance boxes, +X axes and info labels (magenta).
  - The map frame, and a source-pixel grid every 500 px.
- **Ground** switches between the historic map, the colour classification (`textures/classes.png`: roofs red, gardens green, traced water pale blue, final straightened water blue) and the terrain heights (`textures/terrain.jpg`: the elevation map's legend colours over the map, with a contour line every 25 cm).
- **Stats:** fps, draw calls, triangles, object counts, and the view centre in source pixels.

**Terrain** and **Water** are separate toggles. **Terrain** hides the land, quays, surroundings and canal bed, so you can look at the placed models on their own. The historic map stays visible as a flat sheet over the whole frame, following the terrain height, unless **Historic map** is unticked too. **Water** hides only the water surface.

The debug view follows the edited scene. Canal IDs, landmark footprints and house details come from the live model. The stats show how long the last rebuild took.

## How it is built

```
source/gouda_1650_blaeu.jpg   original scan (7584 x 5622)
source/maaiveldhoogte_2006.png  ground elevation of the inner city, 2006 (m NAP)
blender/
  run.sh                      runs Blender headless from WSL (converts paths)
  analyze_map.py              map  ->  public/data/layout.json, land.glb, textures
  terrain.py                  elevation map  ->  public/data/terrain.json, textures/terrain.jpg
  houses.py                   canal-row + infill placement, footprint collisions
  house_specs.py              house dimensions shared by placement and make_assets.py
  land.py                     water mask -> extruded land mesh (quays)
  canals.py                   blobby water -> straight, constant-width canals
  landmarks.py                hand-placed data (edit this to move things)
  make_assets.py              generates the initial models
  make_sluis.py               generates the Donkere Sluis (also make_church, make_gasthuis, make_townhall)
  make_ships.py               generates the two smalschepen, ship and boat
  make_gates.py               generates the six city gates and the Kleine IJsseltoren
  imgutil.py, crop.py         numpy image helpers; gridded debug crops
  assets/                     editable Blender files, one per model
  update_assets.py            exports saved models to public/assets/
  gouda_assets.blend          original combined scene, kept for reference
public/
  assets/*.glb                one file per asset
  data/layout.json            houses, trees, wall outline, landmarks (metres)
  data/scene.json             shared map tracked by Git
  data/scene.local.json       local editor saves, ignored by Git
  data/terrain.json           ground height grid over the map frame (cm NAP, 5 m cells)
  data/land.glb               Blender-built land (reference only; the scene builds its own)
  textures/map.jpg            2048 × 1562 map cropped to the engraved frame
  textures/classes.png        map classification (debug ground texture)
  textures/terrain.jpg        terrain heights over the map (debug ground texture)
src/
  main.js, style.css          the Three.js app: setup, loading, layers, camera
  scene/downloads.js          requests the data and models while the code loads
  scene/model.js              scene.json schema, ids, seeding from layout.json
  scene/geometry.js           pure 2D maths: footprints, row packing, capsules
  scene/terrain.js            ground height lookup (terrain.json, relief)
  scene/gardens.js            garden polygons -> plots, patterns and fruit trees
  scene/placement.js          houses, trees and towers for a scene (no overlaps)
  scene/build.js              scene model -> three.js (land and water rebuilt live)
  scene/instances.js          cached model parts and reusable instance buffers
  scene/visibility.js         camera and shadow checks for 64 m cells
  editor/editor.js            the editor: tools, selection, properties, undo, save
  editor/handles.js           editor overlays and handles
  debug.js                    the debug view
sources.html                  public page listing the historical sources per building
tools/serve.py                static server + PUT /api/scene for the editor
tests/*.test.mjs              node --test tests/*.test.mjs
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

Wide natural water (the IJssel and the Gouwe mouth) keeps its traced shape.

**House placement** (`houses.py`, dimensions in `house_specs.py`):
1. **Canal rows.** Both quays of every straight canal run get a continuous row of narrow houses, set back behind a 5 m quay street, with an occasional alley. Each gable, with its door and windows (the asset's +X end), faces the water.
   - Inside the walls, a quay is built up if the map shows any roofs within about 20 m. Blaeu's angled view often hides the actual quay fronts.
   - Outside the walls, the map's roof density has to be high.
   - Quays whose bank is the city wall (the singel's inner side) stay empty.
2. **Infill.** The other built-up areas are filled from the map's roofs, densest first. Each house faces outward, toward falling roof density, which is usually the street.
3. **No overlaps.** Every footprint, including the roof overhang plus 5 cm, is tested against all houses, the city wall and its towers, the landmark clearance zones (`CLEARANCE` in `landmarks.py`) and trees. Positions are rounded before the test, so `layout.json` holds exactly what was tested.

**Raised land.** The browser builds the land from the scene's canals and rivers (`src/scene/build.js`):
1. Each canal becomes a strip of its width, using `polygon-clipping`.
2. The strips and river polygons are merged into the water.
3. The land is the map frame minus the water.

The land top is one grid over the whole frame, lifted onto the terrain and cut to the land by an alpha mask drawn from the land polygons. Vertical quay walls run from the canal bed up to the ground along every bank. The water stays at 0 m. The mask and quays are rebuilt live whenever a canal changes. The historic map is projected onto the top of the land. Houses, walls, trees, roads, bridges and landmarks stand on the ground; boats float at water level. (`land.py` still builds a flat version in Blender, as `data/land.glb`, for reference.)

**Terrain.** The ground heights come from a 2006 elevation map of the inner city (*Maaiveldhoogte 2006*, in m NAP, `source/maaiveldhoogte_2006.png`). `blender/terrain.py` turns it into `public/data/terrain.json`:
1. **Colours to heights.** Each pixel is matched to the legend swatches and given the middle of its class (−0.7 … +1.5 m; white counts as +2.5 m, but only well inside the city). Street lines, water and lettering are rejected, a 5×5 majority vote cleans up the rest, and the gaps are filled from the surrounding colours.
2. **Modern map onto Blaeu.** A thin-plate spline through 8 control points (`POINTS`: the moat corners, the Haven junction and mouth) warps the modern map onto Blaeu's. Blaeu's city is distorted, so this is approximate, roughly 10–30 m. Add or move points and re-run to improve it; the *Terrain heights* debug ground shows the result over the map.
3. **Grid.** Heights are sampled on a 5 m grid over the map frame and blurred (8 m) so the classes become slopes. Outside the city they ease down to the lowest class over 30 m.

The model shows −0.7 m NAP (the lowest class) at the quay height, 2 m above the water. The city rises up to 3.2 m above that level, highest along the Haven and the IJssel dike. Without `terrain.json` the land is flat.

**Historic map** starts visible at 50% transparency. Use **Map transparency** to fade the map from fully visible (0%) to hidden (100%) while keeping the terrain intact.

```bash
blender/run.sh blender/terrain.py
```

**House placement in the browser** (`src/scene/placement.js`) uses the same collision rules as `houses.py`:
1. Fixed obstacles first: walls and towers, roads, a street at both ends of every bridge, and landmark footprints.
2. Then the house rows, in order.
3. Then individually placed houses that fit outside gardens.
4. Then the trees: the gardens' fruit trees, and the scene's trees outside gardens.

Every house also keeps 2.5 m clear of all water.

**Scale and orientation.** 1 source pixel = 0.35 m (`M_PER_PX`). The world origin is near the Markt. The scene keeps the map's own orientation, so north is roughly up but not exactly.

**Assets.** These are deliberately simple, in metres, with the origin at the base centre and the long axis on +X:
- `house_a` (cobbler's shop), `house_b` (brick dwelling with a stepped gable), `house_c` (weaver's cottage): 100–330 triangles each. Only the `wall` and `roof` materials are tinted per house
- `church` (St. Janskerk), `townhall` (Stadhuis), `gasthuis` (Catharina Gasthuis)
- `sluis` (Donkere Sluis): see *Donkere Sluis* below
- `gate_kleiweg`, `gate_tiendeweg`, `gate_potters`, `gate_dijk`, `gate_veerstal`, `gate_tolhuis`, `ijsseltoren`: see *City gates* below
- `gate` (the generic gate, no longer on the shared map but still available to older saved maps), `tower`, `wall_segment`
- `windmill`: a post mill (standerdmolen) on a brick roundhouse, canvas sails at +X, stairs at -X. The sails hang under a node named `sails`, which the scene spins about its local X (the windshaft, tilted 8°)
- `ship`, `boat`: a smalschip under sail and one at rest, see *Smalschepen* below
- `tree` (the gardens' fruit trees), `linde_a`, `linde_b`, `linde_c` (the scene's trees). The lindens' leaves use the materials `foliage` and `foliage_dark` (in the hollows and underneath), which the scene tints per tree; the trunk is `bark`. Their crowns stay near the 2.4 m radius the map analysis keeps free at scale 1.
- `bridge`: an arched brick bridge, 12 m along X (a 10 m opening plus 1 m landings), 6 m wide, origin at quay level. The scene stretches it to the water width plus 2 m, and to the deck width.

**Donkere Sluis.** `blender/make_sluis.py` builds the lock and its bridge, the Sluisbrug, as one model. Its origin is at water level and its street heights fit this spot only, so moving it leaves the banks uneven.
- **Documented:** around 1600 mitre gates (puntdeuren) in masonry lock heads replaced the lift gate ([Sluizenmuseum](https://www.goudsvirtueelsluizenmuseum.nl/?page_id=112)). The Sluisbrug was a fixed masonry vault forming one whole with the lock ([Bruggenstichting](https://www.bruggenstichting.nl/images/bruggen2007/dec-Gouda.pdf)), it is named in an inspection of 1637, and Blaeu draws its arch. The present lock is 4.75 m wide ([Tijdschrift voor Waterstaatsgeschiedenis, 2000](https://www.jvdn.nl/Downloads/WG/2000/TWG2000_019-033.pdf)). A survey of 1742, before the lock was rebuilt, gives 15 Rijnland feet 1 inch, or 4.74 m, for the "Gemeenlandssluis in de Haven", which by its place in the list is this lock ([Bontenbal](http://gouda-historie.nl/wp-content/uploads/2013/02/Het-heemraadschap-Gouda-probeersel.pdf), appendix I).
- **Bridge width (estimated):** 7.9 m along the canal, give or take half a metre. It is scaled from the [cadastral plan of 1811–1832](https://www.goudatijdmachine.nl/omeka/s/data/item/17762) (1:1250), where the lock opening measures 4.7–4.8 m as a check. That plan shows the vault as rebuilt in the 1770s. No width from around 1650 has been found, and the Bruggenstichting suspects the older bridge was too narrow for carts, so it may have been narrower. Blaeu's plan is not used for this.
- **Estimated:** gate leaves of 2.61 × 2.80 × 0.20 m that turn 72.15°, worked with a boat hook.
- **Conjectural:** the gates standing on the Haven side of the vault and pointing to the Haven, their framing and paddles, the working platforms and stairs, and the height of the vault.
- **Crossing gates (kruisende deuren)** date from the 1778 rebuild by Jan and Arjan Blanken, so the 1650 model leaves them out. Add `--crossing` and another output path to build that version.

**City gates.** `blender/make_gates.py` builds the gates as they may have looked around 1650. Run it with `blender/run.sh blender/make_gates.py blender/assets/ [--force] [name ...]`, then export the same names with `update_assets.py`. The origin is at street level, +X points out of the town, and the masonry goes 2.5 m deeper so no base floats beside the moat. The wall stops inside the masonry of a gate (`GATES` in `src/scene/model.js`), which keeps the passage open.

Archaeology and dated documents come first, then Blaeu for the massing and roofs, then later prints for proportions and details. The main source is [Akkerman in Denslagen, *Gouda* (2001), pp. 83–97](https://www.dbnl.org/tekst/dens002goud01_01/dens002goud01_01_0010.php). The prints are at [oud-gouda.nl](https://www.oud-gouda.nl/stadspoorten/) and [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:City_gates_in_Gouda).
- **Names and places:** from Blaeu's own legend, no. 66 Dijkspoort, 68 Veerstalpoort, 69 Tolhuispoort and 73 Tiendewegspoort. Blaeu draws the gates two to three times too large, so only their position and direction come from the map.
- **Documented sizes:**
  - Kleiwegspoort (1601): 12 × 9 m, towers 2.9 m, passage 3 m.
  - Tiendewegspoort: 21 × 11 m overall, the outer part 10.5 × 10.5 × 16.8 m with a 4.5 m passage and towers 4.8–5 m wide and 21 m high.
  - Potterspoort (1618): 15 × 8 m, measured in 1828 after its towers had gone.
  - Dijkspoort (excavated in 1991): block 8.75 × 8 m, passage 3 m, two walls of 8 m, towers 3.9 m, round and stone-faced outside.
  - Veerstalpoort (river front 1624): about 9 × 8 m, passage 3 m.
  - Tolhuispoort (renewed 1623): 7 × 6 m.
- **Sources that disagree:** two 5 m towers beside a 4.5 m passage do not fit within the 11 m given for the Tiendewegspoort. The model lets the towers project, 14.1 m overall, as Vetter's print suggests. A drawing of the Kleiwegspoort labelled 1612 shows a hipped roof and round towers; the model follows Blaeu's saddle roof with stepped gables.
- **Assumed:** the source does not say whether the sizes of the Kleiwegspoort and Veerstalpoort include their towers. The model takes them as the block alone, so with the towers they measure 14 × 11 m and 9.2 × 10 m.
- **Estimated:** nearly all heights, scaled from prints. The Dijkspoort is the firmest: its elevation of 1840, scaled to the excavated width, gives eaves at 8.6 m and the roof at 12.9 m, and its passage then measures 2.9 m.
- **Conjectural:** window layout, colours, the backs of the gates, and the whole size of the Kleine IJsseltoren (5.5 m square, 14.5 m high), for which no measurements were found.
- **Left out as later work:** the onion tops of the Tiendewegspoort, the columned front of the Dijkspoort (about 1738) and the hipped roof of the Kleiwegspoort. The small gates without a carriageway, such as the Doelenpoortje, are not modelled.
- **Changed around the gates:** the singel was widened up to the Kleiwegspoort and given a bridge, the bridge at the Potterspoort was shortened to meet the drawbridge, a short wall joins the Tiendewegspoort to the north, the wall tower that would have stood inside that gate was removed, and three wall corners moved by 1.3 to 2.6 m to meet the masonry.

**Smalschepen.** `blender/make_ships.py` builds both ships on one hull, bow at +X, origin at water level. A smalschip was an inland trader built just narrow enough to pass through Gouda, so through the Donkere Sluis.
- **Documented:** 60 Amsterdam feet long, 16 wide, 14 across the flat bottom and 7 deep, or 17.0 × 4.53 × 3.96 × 1.98 m (Witsen, 1671, p. 171). Van Yk (1697) names passing through Gouda as the only difference from a wijdschip. Both are quoted in [*Soorten tjalken*](https://ssrp.sites.kirra.nl/publicaties/bibliotheek/boeken-over-scheepstypes/nederlandse-jachten-binnenschepen-en-visschersvaartuigen/$80177/hoofdstuk-iii-soorten-tjalken), pp. 162–164.
- **From period drawings:** three 17th-century Dutch views supplied for this model: Reinier Nooms' etching [*Een Damsout, Een Smalschip*](https://www.rijksmuseum.nl/nl/collectie/object/RP-P-OB-20.531--93dc8606ef43d800f3a7350b435dc9ec), his [*Een Vriesche Kaegh, Een Gelderse Kaegh*](https://www.rijksmuseum.nl/nl/collectie/object/RP-P-OB-20.544--53e2770d4e760dd46aceec6b6c206863), and a drawing of shipping before a city. The ship at rest follows the Gelderse kaag, a related type, not a smalschip. They give the sheer, the tall rudder, the arched hatches between side decks, the hood and chimney before the mast, the rubbing timbers on the bow, the leeboards and the sprit rig. The mast position and spar lengths are scaled from that kaag, taking its hull as 60 feet.
- **Estimated:** 0.95 m draught, bulwark heights, leeboard size, colours and deck fittings.
- **Simplified:** the sails and flags keep one trim, with the sails filled to port, whatever the wind setting. There is no crew.

Houses, trees and the wall are drawn as `InstancedMesh`. Wall and roof colours vary per instance, so the `wall` and `roof` material names matter, as do `foliage` and `foliage_dark` on the lindens.

House shells and trees use 64 m cells for visibility checks. Each cell covers the models and their possible shadows. The debug panel shows how many instances remain for the view and shadows. House cells within 240 m of the camera keep full shadows, including cells whose projected shadows reach that area. Beyond 280 m, walls and roofs still cast shadows while fine façade shadows drop out.

House details switch by distance to the nearest point of a cell, including camera height. The different thresholds on approach and retreat prevent flicker when panning.

| Detail | Cell size | Appears within | Disappears beyond |
|---|---|---|---|
| Sills, hinges, steps, shop signs, barrels and plants | 12 m | 45 m | 55 m |
| Benches, gate surrounds, gable caps and the sides of timberwork | 24 m | 150 m | 175 m |

Brick windows simulate a 16 cm recess by shifting the frame and glass with the viewing angle. This estimated depth fades between 40 and 70 m. Timber shopfronts and door fanlights stay flush. Rooflines, stepped gables, door faces, windows and their night lighting remain visible at long range. The signs, yard furnishings and darker drainage courses along the paving are illustrative. They do not identify documented trades or drain locations.

**Street trees.** Within 45 m, each linden and fruit tree switches to a branching model with textured bark and overlapping sprays of leaves. Beyond 55 m, the simpler model keeps the bark texture and uses a repeating leaf texture on its crown. The distant linden cutouts also include these textures. The crown outline can change slightly at the switch.

**Distant lindens.** At startup the viewer renders 56 views of each used linden variant to a texture atlas. Beyond 480 m from the nearest point of a cell, each linden uses a two-triangle cutout instead of 372 triangles. The simpler 3D model returns at 400 m. The main view, canal reflections and sun shadows each select their own angle. The cutouts approximate lighting and depth, so outlines can shift slightly when the angle changes.

Compare `?debug` with `?debug&impostors=0` at the same camera position. The tree total includes the cutouts shown as “cards”.

## Iterating

Edit and save `blender/assets/<name>.blend`. Keep the top-level empty named
`<name>` at the origin. The exporter includes the entire active scene and
resets the root location for export only. Run from the project root:

```bash
./blender/update_assets.py        # all models
./blender/update_assets.py ship   # just ship
```

Only changed GLBs are replaced in `public/assets/`. The combined scene is
independent.

Export also bakes ambient occlusion with Cycles into a JPEG on a separate UV set.
It is stored as the glTF occlusion map, and the viewer applies it only to sky light
and ambient light. Expect a few seconds per house and about two minutes for a full export.
Trees and the detailed church, gasthuis and townhall are skipped (`NO_AO` in the script),
because their many small faces leave texture islands too small to be useful. Use `make_assets.py` only for generating initial models in a
separate directory, as it overwrites its outputs.

The viewer and editor work without the original images. Git ignores `source/`.
To regenerate the map, place the 7584 × 5622 scan linked in the [README](../README.md)
at `source/gouda_1650_blaeu.jpg`. Terrain analysis also needs `source/maaiveldhoogte_2006.png`.

To move landmarks or change the scale, edit `blender/landmarks.py`, then rebuild the layout.
Append `--map-only` to regenerate just the viewer texture.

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
- Landmark positions are estimated from crops by eye. Windmill placement in particular is worth checking. The city gates follow Blaeu's map, not a modern survey. The Veerstalpoort, Tolhuispoort and Kleine IJsseltoren were adjusted by hand in the editor.
- The water comes from Blaeu's map. It was checked against a separate top-down canal plan of Gouda. The singel, Gouwe, IJssel, the ring canal round the centre and the long harbours to the IJssel all match. Some of the plan's shorter canals, in the western quarter and around the church, are missing or only partly picked up.
- The editor only knows the roads you draw; the rest of the street network is still just the map texture. Only 3 bridges are detected from the map, so most bridges have to be placed by hand.
- The terrain is today's ground level (2006), not 1650's; the city has been raised and has settled since. It is matched to Blaeu's map through a handful of points, so local features can be off by tens of metres.
- Re-packing the seeded rows in the browser gives about 7% fewer canal-row houses than the Blender analysis (943 instead of 1018). The browser also keeps a 2.5 m strip along all water free, where Blender only checked that a house was out of the water.
