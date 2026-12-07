"""Load, repair, inspect, and export mesh geometry with trimesh."""

from __future__ import annotations

import subprocess
from io import BytesIO
from os import PathLike
from pathlib import Path
from typing import BinaryIO, Literal

import numpy as np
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


def normalize_for_printing(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """Return a copy centered on X/Y, resting on Z=0, with a 100 mm longest side.

    The scale is uniform, so the source mesh proportions are preserved. The
    original mesh is left unchanged.
    """
    if mesh.is_empty or len(mesh.vertices) == 0:
        raise ValueError("Cannot normalize an empty mesh.")
    if not np.isfinite(mesh.vertices).all():
        raise ValueError("Cannot normalize a mesh with non-finite vertices.")

    longest_axis = float(np.max(mesh.extents))
    if not np.isfinite(longest_axis) or longest_axis <= 0:
        raise ValueError("Cannot normalize a mesh with zero or invalid dimensions.")

    normalized = mesh.copy()
    bounds = normalized.bounds
    center_xy = (bounds[0, :2] + bounds[1, :2]) / 2.0
    normalized.apply_translation((-center_xy[0], -center_xy[1], -bounds[0, 2]))
    normalized.apply_scale(100.0 / longest_axis)
    return normalized


def export_fbx(
    source_glb: str | PathLike[str],
    destination: str | PathLike[str],
    *,
    timeout_seconds: int = 600,
) -> Path:
    """Convert a GLB to FBX through the installed headless Blender executable."""
    input_path = Path(source_glb).resolve()
    output_path = Path(destination).resolve()
    if input_path.suffix.lower() != ".glb" or not input_path.is_file():
        raise ValueError("The input must be an existing .glb file.")
    if output_path.suffix.lower() != ".fbx":
        raise ValueError("The output path must end in .fbx.")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    command = [
        "blender", "--background", "--python", "blender_export.py", "--",
        str(input_path), str(output_path),
    ]
    try:
        subprocess.run(
            command,
            cwd=Path(__file__).resolve().parent,
            check=True,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
        )
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or exc.stdout or "Blender conversion failed.").strip()
        raise RuntimeError(detail[-4000:]) from exc

    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise RuntimeError("Blender completed without creating an FBX file.")
    return output_path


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
