"""
Geometry checks for the tape-measure maths, on shapes with known answers.
Needs only numpy (no model files, no GPU).
"""
import math

import numpy as np
import pytest

from validate_twin import convex_hull, perimeter, slice_loops


def cylinder(radius, height, segments=256, rings=20):
    """Closed triangle mesh of a vertical (Y-up) cylinder standing on y=0."""
    verts = []
    for r in range(rings + 1):
        y = height * r / rings
        for s in range(segments):
            a = 2 * math.pi * s / segments
            verts.append((radius * math.cos(a), y, radius * math.sin(a)))
    faces = []
    for r in range(rings):
        for s in range(segments):
            a, b = r * segments + s, r * segments + (s + 1) % segments
            c, d = a + segments, b + segments
            faces += [(a, b, d), (a, d, c)]
    return np.array(verts, float), np.array(faces, int)


def test_cylinder_girth_matches_circumference():
    verts, faces = cylinder(radius=0.15, height=1.0)
    loops = slice_loops(verts, faces, 0.53)
    assert len(loops) == 1
    girth_cm = perimeter(convex_hull(loops[0])) * 100
    assert girth_cm == pytest.approx(2 * math.pi * 15, rel=1e-3)


def test_two_legs_give_two_loops():
    left, faces = cylinder(radius=0.08, height=0.8)
    right = left + np.array([0.25, 0, 0])
    verts = np.vstack([left, right])
    faces = np.vstack([faces, faces + len(left)])
    assert len(slice_loops(verts, faces, 0.4)) == 2


def test_convex_hull_bridges_a_concave_dent():
    # A square with a notch: a tape spans the notch, so the girth is the square's perimeter
    pts = np.array([[0, 0], [1, 0], [1, 1], [0.6, 1], [0.5, 0.7], [0.4, 1], [0, 1]], float)
    assert perimeter(convex_hull(pts)) == pytest.approx(4.0)


def test_fuse_views_hull_matches_validator():
    fuse_views = pytest.importorskip("fuse_views", reason="needs torch, smplx and trimesh (the ML1 environment)")
    rng = np.random.default_rng(0)
    pts = rng.normal(size=(200, 2))
    assert fuse_views._convex_hull_perimeter(pts) == pytest.approx(perimeter(convex_hull(pts)), rel=1e-9)
