"""Load, repair, inspect, and export mesh geometry with trimesh."""

from __future__ import annotations

from io import BytesIO
from os import PathLike
from pathlib import Path
from typing import BinaryIO, Literal

import trimesh

MeshSource = str | PathLike[str] | bytes | bytearray | BinaryIO
ExportFormat = Literal["obj", "stl"]


def load_glb(source: MeshSource) -> trimesh.Trimesh:
    """Load a GLB mesh, flattening scene transforms into one mesh.

    ``source`` may be a filesystem path, GLB bytes, or a binary file object.
    Empty scenes and non-mesh assets are rejected with ``ValueError``.
    """
    if isinstance(source, (bytes, bytearray)):
        source = BytesIO(source)
    elif hasattr(source, "seek"):
        source.seek(0)  # type: ignore[union-attr]

    try:
        loaded = trimesh.load(source, file_type="glb", force="scene", process=True)
    except Exception as exc:  # trimesh exposes several loader-specific exceptions
        raise ValueError(f"Could not load the GLB file: {exc}") from exc

    if isinstance(loaded, trimesh.Scene):
        if not loaded.geometry:
            raise ValueError("The GLB contains no mesh geometry.")
        mesh = loaded.to_geometry()
    elif isinstance(loaded, trimesh.Trimesh):
        mesh = loaded
    else:
        raise ValueError("The GLB does not contain a triangle mesh.")

    if not isinstance(mesh, trimesh.Trimesh) or mesh.is_empty or len(mesh.faces) == 0:
        raise ValueError("The GLB contains no triangle faces.")
    return mesh


def check_manifoldness(mesh: trimesh.Trimesh) -> bool:
    """Return whether every mesh edge belongs to exactly two faces."""
    return bool(mesh.is_watertight)


def repair_mesh(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """Copy a mesh, fill supported boundary holes, and repair face winding.

    ``trimesh.repair.fill_holes`` can fill triangular and rectangular holes;
    it does not guarantee repair of arbitrary boundaries. Callers should check
    ``check_manifoldness`` after this function before accepting an export.
    """
    repaired = mesh.copy()
    trimesh.repair.fill_holes(repaired)
    trimesh.repair.fix_normals(repaired, multibody=True)
    if repaired.is_watertight:
        trimesh.repair.fix_inversion(repaired, multibody=True)
    return repaired


def export_mesh(mesh: trimesh.Trimesh, file_format: ExportFormat) -> bytes:
    """Serialize a mesh as OBJ or STL bytes."""
    if file_format not in ("obj", "stl"):
        raise ValueError("Supported mesh export formats are 'obj' and 'stl'.")
    output = mesh.export(file_type=file_format)
    return output.encode("utf-8") if isinstance(output, str) else bytes(output)


def export_obj(mesh: trimesh.Trimesh, destination: str | PathLike[str]) -> Path:
    """Write an OBJ file and return its path."""
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(export_mesh(mesh, "obj"))
    return path


def export_stl(mesh: trimesh.Trimesh, destination: str | PathLike[str]) -> Path:
    """Write a binary STL file and return its path."""
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(export_mesh(mesh, "stl"))
    return path
