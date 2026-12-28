"""
Hand-placed data for the Gouda scene, in source-image pixels of
source/gouda_1650_blaeu.jpg (7584 x 5622).  Edit and re-run analyze_map.py.

rot = degrees, clockwise in the image, of the asset's +X axis.
"""

M_PER_PX = 0.35                    # ~1.1 km between Kleiwegpoort and the IJssel
LAND_HEIGHT = 2.0                # quay height above the water (m)
CENTER = (4000, 2800)              # world origin (near the Markt)
FRAME = (835, 515, 6675, 4970)     # inside of the engraved red frame

# Cartouches, coats of arms and legends: never treat these as buildings/water.
EXCLUDE_RECTS = [
    (830, 515, 1560, 1360),    # coat of arms, Holland
    (1480, 515, 2950, 1060),   # "GOUDA" cartouche + ribbons
    (4560, 515, 6050, 1110),   # dedication cartouche + ribbons
    (6220, 515, 6770, 1360),   # coat of arms, Gouda
    (830, 1540, 1930, 2070),   # legend a-l
    (5850, 1600, 6770, 2010),  # legend m-y
    (830, 3090, 2020, 5155),   # numbered street legend
]
# Open squares that are pale enough to look like water.
NOT_WATER_RECTS = [
    (3880, 2000, 4250, 2650),  # Markt
]

# Half-extents (m, along the asset's X / across) kept free of houses and trees.
CLEARANCE = {
    'church': (72, 30),
    'townhall': (16, 11),
    'gate': (12, 12),
    'gate_kleiweg': (7, 5.5),
    'gate_tiendeweg': (10.5, 7.05),
    'gate_potters': (8.2, 4.8),
    'gate_dijk': (10, 5.5),
    'gate_veerstal': (4.6, 5),
    'gate_tolhuis': (3.5, 3),
    'ijsseltoren': (2.75, 2.75),
    'tower': (7, 7),
    'windmill': (8, 8),
}

LANDMARKS = [
    {'name': 'St. Janskerk', 'asset': 'church', 'px': (4450, 2740), 'rot': 4},
    {'name': 'Stadhuis', 'asset': 'townhall', 'px': (4170, 2400), 'rot': 90},
    # City gates: +X points out of the town. See "City gates" in docs/guide.md.
    {'name': 'Kleiwegspoort', 'asset': 'gate_kleiweg', 'px': (3799, 1024), 'rot': -103},
    {'name': 'Potterspoort', 'asset': 'gate_potters', 'px': (2399, 2537), 'rot': -179},
    {'name': 'Tiendewegspoort', 'asset': 'gate_tiendeweg', 'px': (5209, 2082), 'rot': -3},
    {'name': 'Dijkspoort', 'asset': 'gate_dijk', 'px': (4764, 4463), 'rot': 140},
    {'name': 'Veerstalpoort', 'asset': 'gate_veerstal', 'px': (4960, 4347), 'rot': 53},
    {'name': 'Tolhuispoort', 'asset': 'gate_tolhuis', 'px': (5151, 4211), 'rot': 53},
    {'name': 'Kleine IJsseltoren', 'asset': 'ijsseltoren', 'px': (5264, 4193), 'rot': -30},
    {'name': 'Wall tower', 'asset': 'tower', 'px': (2640, 3740), 'rot': 0},
    {'name': 'Wall tower', 'asset': 'tower', 'px': (2950, 3960), 'rot': 0},
    {'name': 'Wall tower', 'asset': 'tower', 'px': (3980, 4340), 'rot': 0},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (2540, 3520), 'rot': 30},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (2840, 3820), 'rot': 20},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (3200, 4100), 'rot': 10},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (3580, 4140), 'rot': 0},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (3840, 4240), 'rot': -10},
    {'name': 'Windmill', 'asset': 'windmill', 'px': (5520, 3930), 'rot': -40},
    {'name': 'Ship', 'asset': 'ship', 'px': (5660, 4340), 'rot': 0},
    {'name': 'Barge', 'asset': 'boat', 'px': (5260, 4560), 'rot': 70},
    {'name': 'Barge', 'asset': 'boat', 'px': (1670, 2520), 'rot': -20},
    {'name': 'Barge', 'asset': 'boat', 'px': (1340, 2760), 'rot': -15},
]

# Coarse polygon through the middle of the singel (moat) / IJssel; the town is
# flood-filled inside it, so it only needs to stay within the water.
MOAT_POLY = [(x * 8, y * 8) for (x, y) in [
    (470, 103), (540, 138), (600, 178), (650, 228), (676, 250), (665, 320),
    (670, 400), (680, 480), (692, 505), (650, 518), (618, 532), (590, 548),
    (530, 546), (460, 536), (390, 511), (330, 470), (300, 420), (290, 360),
    (300, 310), (330, 258), (380, 198), (430, 140),
]]
