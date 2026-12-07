# Mesh Worker

FastAPI service for inspecting and converting GLB meshes with `trimesh`.

## Install and run

```sh
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
uvicorn main:app --reload
```

Run those commands from `services/mesh-worker`. The health probe is `GET /health`. `POST /export/obj` and `POST /export/stl` accept a multipart field named `file` containing a `.glb`; the worker fills supported holes, repairs normals, rejects meshes that remain non-watertight, and returns the requested file. Uploads are limited to 50 MiB.

## Geometry module

`processor.py` exposes `load_glb`, `check_manifoldness`, `repair_mesh`, `export_mesh`, `export_obj`, and `export_stl`. Repairs operate on a mesh copy. `trimesh.repair.fill_holes` handles simple triangular and rectangular holes; it cannot guarantee repair of every boundary, so exports are gated on `mesh.is_watertight` after repair.

Run the pytest unit suite with `python -m pytest -q` from this directory. It generates a trimesh box in memory and covers GLB loading, watertightness, a repairable hole, inverted normals, OBJ/STL round trips, output files, health-handler data, and route registration.
