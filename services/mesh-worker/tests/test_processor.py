from io import BytesIO

import numpy as np
import pytest
import trimesh

from main import app, health
from processor import (
    check_manifoldness,
    export_mesh,
    export_obj,
    export_stl,
    load_glb,
    repair_mesh,
)

@pytest.fixture
def primitive_mesh() -> trimesh.Trimesh:
    return trimesh.creation.box(extents=(2.0, 3.0, 4.0))


@pytest.fixture
def primitive_glb(primitive_mesh: trimesh.Trimesh) -> bytes:
    return primitive_mesh.export(file_type="glb")


def test_load_glb_from_bytes(primitive_glb: bytes) -> None:
    mesh = load_glb(primitive_glb)

    assert isinstance(mesh, trimesh.Trimesh)
    assert mesh.is_watertight
    np.testing.assert_allclose(mesh.extents, [2.0, 3.0, 4.0])


def test_check_manifoldness_reports_open_boundary(primitive_mesh: trimesh.Trimesh) -> None:
    open_mesh = primitive_mesh.copy()
    open_mesh.update_faces(np.arange(len(open_mesh.faces) - 1))
    open_mesh.remove_unreferenced_vertices()

    assert not check_manifoldness(open_mesh)


def test_repair_mesh_fills_a_triangular_hole(primitive_mesh: trimesh.Trimesh) -> None:
    open_mesh = primitive_mesh.copy()
    open_mesh.update_faces(np.arange(len(open_mesh.faces) - 1))
    open_mesh.remove_unreferenced_vertices()
    assert not open_mesh.is_watertight

    repaired = repair_mesh(open_mesh)

    assert repaired.is_watertight
    assert repaired.volume > 0
    # Repair operates on a copy; the supplied mesh remains open.
    assert not open_mesh.is_watertight


def test_repair_mesh_fixes_inverted_winding(primitive_mesh: trimesh.Trimesh) -> None:
    inverted = primitive_mesh.copy()
    inverted.invert()
    assert inverted.volume < 0

    repaired = repair_mesh(inverted)

    assert repaired.is_watertight
    assert repaired.volume > 0


@pytest.mark.parametrize("file_format", ["obj", "stl"])
def test_export_mesh_round_trip(primitive_mesh: trimesh.Trimesh, file_format: str) -> None:
    payload = export_mesh(primitive_mesh, file_format)  # type: ignore[arg-type]
    loaded = trimesh.load(BytesIO(payload), file_type=file_format, force="mesh")

    assert isinstance(loaded, trimesh.Trimesh)
    assert loaded.is_watertight
    np.testing.assert_allclose(loaded.extents, primitive_mesh.extents)


def test_export_helpers_write_files(primitive_mesh: trimesh.Trimesh, tmp_path) -> None:
    obj_path = export_obj(primitive_mesh, tmp_path / "exports" / "model.obj")
    stl_path = export_stl(primitive_mesh, tmp_path / "exports" / "model.stl")

    assert obj_path.is_file() and obj_path.stat().st_size > 0
    assert stl_path.is_file() and stl_path.stat().st_size > 0


def test_health_endpoint_handler() -> None:
    assert health() == {"status": "ok", "service": "mesh-worker"}


def test_fastapi_routes_are_registered() -> None:
    paths = {route.path for route in app.routes}

    assert "/health" in paths
    assert "/export/{file_format}" in paths
