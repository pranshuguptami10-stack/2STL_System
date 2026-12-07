# Mesh Worker

FastAPI service for inspecting and converting GLB meshes with `trimesh` and headless Blender.

## Install and run

```sh
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
uvicorn main:app --reload
```

Run those commands from `services/mesh-worker`. The health probe is `GET /health`. `POST /export/obj` and `POST /export/stl` accept a multipart field named `file` containing a `.glb`; the worker fills supported holes, repairs normals, rejects meshes that remain non-watertight, and returns the requested file. `POST /export/fbx` accepts the same upload and uses the `blender` executable on `PATH` to import the GLB and export an FBX with embedded image textures. Blender must be installed in the worker runtime for this endpoint. Uploads are limited to 50 MiB.

## Geometry module

`processor.py` exposes `load_glb`, `check_manifoldness`, `repair_mesh`, `normalize_for_printing`, `export_mesh`, `export_obj`, `export_stl`, and `export_fbx`. `normalize_for_printing` returns a copy centered on X/Y, places the lowest vertex at Z=0, and uniformly scales the longest bounding-box axis to 100 mm. `blender_export.py` is the Blender-side import/export script used by `export_fbx`. Repairs and normalization operate on mesh copies. `trimesh.repair.fill_holes` handles simple triangular and rectangular holes; it cannot guarantee repair of every boundary, so OBJ/STL exports are gated on `mesh.is_watertight` after repair.

Run the pytest unit suite with `python -m pytest -q` from this directory. It generates a trimesh box in memory and covers GLB loading, watertightness, a repairable hole, inverted normals, OBJ/STL round trips, output files, health-handler data, and route registration.
