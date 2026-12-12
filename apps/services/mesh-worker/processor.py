"""Load, repair, inspect, and export mesh geometry with trimesh."""

from __future__ import annotations

import subprocess
from dataclasses import dataclass
from io import BytesIO
from os import PathLike
from pathlib import Path
from typing import BinaryIO, Literal

import numpy as np
import trimesh

MeshSource = str | PathLike[str] | bytes | bytearray | BinaryIO
ExportFormat = Literal["obj", "stl"]
MIN_WALL_THICKNESS_MM = 1.0
THICKNESS_SAMPLE_COUNT = 128


@dataclass(frozen=True)
class PrintProcessingResult:
    mesh: trimesh.Trimesh
    dimensions_mm: dict[str, float]
    printability_warnings: list[str]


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


def _merge_tolerance(mesh: trimesh.Trimesh) -> float:
    """Choose a small vertex-weld tolerance relative to the source bounds."""
    extent = float(np.max(mesh.extents))
    if not np.isfinite(extent):
        raise ValueError("Cannot repair a mesh with invalid dimensions.")
    return max(extent * 1e-6, np.finfo(np.float64).eps * max(extent, 1.0) * 32.0)


def repair_mesh(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """Copy and clean a mesh, weld close vertices, fill simple holes, and orient faces.

    ``trimesh.repair.fill_holes`` can fill triangular and rectangular holes;
    it does not guarantee repair of arbitrary boundaries. Callers should check
    ``check_manifoldness`` after this function before accepting an export.
    """
    if mesh.is_empty or len(mesh.faces) == 0:
        raise ValueError("Cannot repair a mesh without faces.")
    if not np.isfinite(mesh.vertices).all():
        raise ValueError("Cannot repair a mesh with non-finite vertices.")

    repaired = mesh.copy()
    tolerance = _merge_tolerance(repaired)
    digits_vertex = max(0, int(np.ceil(-np.log10(tolerance))))
    repaired.merge_vertices(
        digits_vertex=digits_vertex,
        merge_tex=True,
        merge_norm=True,
    )
    repaired.update_faces(repaired.unique_faces())
    repaired.update_faces(repaired.nondegenerate_faces(height=tolerance))
    repaired.remove_unreferenced_vertices()
    if repaired.is_empty or len(repaired.faces) == 0:
        raise ValueError("Mesh cleanup removed all triangle faces.")
    trimesh.repair.fill_holes(repaired)
    trimesh.repair.fix_normals(repaired, multibody=True)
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


def dimensions_mm(mesh: trimesh.Trimesh) -> dict[str, float]:
    """Read X/Y/Z bounds from the final scaled mesh in millimeter units."""
    extents = np.asarray(mesh.extents, dtype=np.float64)
    if extents.shape != (3,) or not np.isfinite(extents).all():
        raise ValueError("Cannot measure invalid mesh dimensions.")
    return {axis: float(value) for axis, value in zip(("x", "y", "z"), extents, strict=True)}


def printability_warnings(
    mesh: trimesh.Trimesh,
    *,
    min_wall_thickness_mm: float = MIN_WALL_THICKNESS_MM,
    sample_count: int = THICKNESS_SAMPLE_COUNT,
) -> list[str]:
    """Return edge and sampled thin-wall warnings for a mesh already scaled to mm."""
    if not np.isfinite(min_wall_thickness_mm) or min_wall_thickness_mm <= 0:
        raise ValueError("Minimum wall thickness must be a positive finite number of millimeters.")
    if sample_count < 1:
        raise ValueError("Thickness sample count must be positive.")

    warnings: list[str] = []
    edge_counts = np.bincount(
        mesh.edges_unique_inverse,
        minlength=len(mesh.edges_unique),
    )
    boundary_edges = int(np.count_nonzero(edge_counts == 1))
    non_manifold_edges = int(np.count_nonzero(edge_counts > 2))
    if boundary_edges:
        warnings.append(f"Mesh still has {boundary_edges} boundary edges.")
    if non_manifold_edges:
        warnings.append(f"Mesh still has {non_manifold_edges} non-manifold edges.")

    if not mesh.is_watertight:
        return warnings

    thickness_check = getattr(trimesh.proximity, "thickness", None)
    if thickness_check is None:
        warnings.append("Thin-wall analysis is unavailable in this trimesh version.")
        return warnings

    points, face_indices = trimesh.sample.sample_surface(
        mesh,
        min(sample_count, max(1, len(mesh.faces))),
        seed=0,
    )
    try:
        thickness = thickness_check(
            mesh,
            points,
            normals=mesh.face_normals[face_indices],
            method="ray",
        )
    except (ImportError, ModuleNotFoundError):
        warnings.append("Thin-wall analysis is unavailable because the spatial-index dependency is missing.")
        return warnings

    finite_thickness = thickness[np.isfinite(thickness)]
    if len(finite_thickness) and float(finite_thickness.min()) < min_wall_thickness_mm:
        warnings.append(
            f"Sampled wall thickness is below {min_wall_thickness_mm:.1f} mm "
            f"(minimum sample: {float(finite_thickness.min()):.3f} mm)."
        )
    return warnings


def process_for_printing(mesh: trimesh.Trimesh) -> PrintProcessingResult:
    """Repair, scale to the worker's 100 mm print envelope, and report final checks."""
    repaired = repair_mesh(mesh)
    normalized = normalize_for_printing(repaired)
    final_dimensions = dimensions_mm(normalized)
    warnings = printability_warnings(normalized)
    return PrintProcessingResult(
        mesh=normalized,
        dimensions_mm=final_dimensions,
        printability_warnings=warnings,
    )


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
