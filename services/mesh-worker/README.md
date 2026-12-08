# Mesh worker

The mesh worker is a standalone FastAPI service. It accepts GLB uploads,
repairs and inspects their geometry, and exports OBJ, STL, or FBX files.
Trimesh handles inspection and OBJ/STL; headless Blender handles FBX.

## Run locally

From `services/mesh-worker`:

```sh
python -m venv .venv
# Activate .venv, then:
pip install -r requirements-dev.txt
uvicorn main:app --reload
```

The service requires Python 3.10 or newer. `rtree` provides the spatial index
used by thin-wall checks. Blender must be installed on `PATH` for FBX export.
The development requirements include pytest; the production requirements do
not.

## Run with Docker

The Docker image uses Python 3.11 slim and Blender 4.5.17's official Linux x64
archive. The build checks the archive against Blender's published SHA-256
manifest. The final image runs as an unprivileged user, omits development
packages and the downloaded archive, and targets `linux/amd64`.

From this directory:

```sh
docker build -t image2print-mesh-worker .
docker run --rm -p 8000:8000 image2print-mesh-worker
```

The API listens on port 8000. Its health check calls `GET /health`. Starting
the API does not launch Blender; Blender starts only for an FBX request.

## API routes

| Route | Description |
| --- | --- |
| `GET /health` | Liveness check. |
| `POST /inspect` | Repairs and normalizes a GLB, then returns dimensions, face count, watertightness, and printability warnings. |
| `POST /export/obj` | Repairs a GLB and returns an OBJ. |
| `POST /export/stl` | Repairs a GLB and returns an STL. |
| `POST /export/fbx` | Uses Blender to import a GLB and return an FBX with embedded textures. |

Each POST route expects a multipart field named `file` containing a `.glb`
file. Uploads are limited to 50 MiB. OBJ and STL export return HTTP 422 if the
repaired mesh is still non-watertight. FBX export has a ten-minute Blender
timeout.

Example health check and OBJ export:

```sh
curl http://localhost:8000/health
curl -F "file=@model.glb" http://localhost:8000/export/obj -o model.obj
```

## Mesh repair and dimensions

`repair_mesh()` works on a copy. It merges close vertices, removes duplicate
and degenerate faces, fills supported holes, fixes face winding, and orients
watertight components outward. Hole filling is limited by the shapes Trimesh
can safely repair.

`/inspect` normalizes a copy for printing: it centers X and Y, places the
lowest point at Z=0, and scales the longest side to 100 mm. It then measures
the final bounds to return `dimensionsMm`.

The response also contains `polygonCount`, `watertight`, and
`printabilityWarnings`. Warnings cover remaining boundary or non-manifold
edges and sampled wall thickness below 1 mm. Thin-wall checks sample 128
surface points and require `rtree`; they are general estimates, not a
material-specific print guarantee.

## Development

`processor.py` contains GLB loading, repair, print normalization, inspection,
and OBJ/STL serialization. `blender_export.py` is the Blender-side FBX script.

Run the worker tests from this directory with:

```sh
python -m pytest -q
```

The Next.js app dispatches jobs to a `/convert` worker contract. This
standalone service does not implement that orchestration endpoint; see the
[worker callback contract](../../apps/web/docs/worker-contract.md) and
[project architecture](../../docs/architecture.md).
