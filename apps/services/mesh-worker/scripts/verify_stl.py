#!/usr/bin/env python3
"""Check that an STL has finite vertices and positive signed volume."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import trimesh


def verify_stl(path: Path) -> tuple[int, float]:
    if path.suffix.lower() != ".stl":
        raise ValueError("Input file must use the .stl extension.")
    if not path.is_file():
        raise FileNotFoundError(f"STL file not found: {path}")
    if path.stat().st_size == 0:
        raise ValueError("STL file is empty.")

    loaded = trimesh.load(path, file_type="stl", force="mesh", process=False)
    if not isinstance(loaded, trimesh.Trimesh) or loaded.is_empty or len(loaded.faces) == 0:
        raise ValueError("STL does not contain triangle faces.")

    vertices = np.asarray(loaded.vertices, dtype=np.float64)
    if vertices.size == 0:
        raise ValueError("STL does not contain vertices.")
    nan_count = int(np.isnan(vertices).any(axis=1).sum())
    if nan_count:
        raise ValueError(f"STL contains {nan_count} vertices with NaN coordinates.")
    if not np.isfinite(vertices).all():
        raise ValueError("STL contains infinite or otherwise non-finite vertex coordinates.")

    volume = float(loaded.volume)
    if not np.isfinite(volume) or volume <= 0:
        raise ValueError(f"STL must have positive finite volume; measured {volume}.")
    return len(vertices), volume


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify that an STL has finite vertices and positive volume.")
    parser.add_argument("stl", type=Path, help="Path to the generated .stl file")
    args = parser.parse_args()

    try:
        vertex_count, volume = verify_stl(args.stl)
    except (OSError, ValueError, ImportError) as error:
        print(f"STL verification failed: {error}", file=sys.stderr)
        return 1

    print(f"STL verification passed: {args.stl}")
    print(f"Vertices: {vertex_count:,} (0 with NaN or non-finite coordinates)")
    print(f"Volume: {volume:.6g} cubic units")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
