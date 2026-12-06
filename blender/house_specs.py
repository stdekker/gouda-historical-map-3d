"""
House dimensions shared by make_assets.py (geometry) and analyze_map.py
(placement), so the collision footprints always match the models.

Each house: ridge along +X, street gable (door + windows) at the +X end.
"""

#          depth (X)  width (Y)  wall_h  roof_h
HOUSES = {
    'house_a': (9.0, 6.0, 7.0, 5.0),
    'house_b': (10.0, 6.5, 9.5, 5.5),
    'house_c': (8.0, 7.5, 5.5, 4.5),
}
VARIANTS = list(HOUSES)          # index in layout.json -> asset name
ROOF_OVERHANG = 0.35             # roof sticks out this far at the sides, half at the gables


def footprint(variant, sx=1.0, sz=1.0):
    """Full (depth, width) of a house incl. roof overhang, after scaling."""
    depth, width = HOUSES[VARIANTS[variant]][:2]
    return depth * sx + ROOF_OVERHANG, width * sz + 2 * ROOF_OVERHANG
