# Mesh Worker

FastAPI service for inspecting and converting GLB meshes with `trimesh` and headless Blender.

## Install and run

From `services/mesh-worker`:

```sh
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements-dev.txt
uvicorn main:app --reload
```

The service requires Python 3.10 or newer. `rtree` provides the spatial index used by thin-wall checks. Blender must be installed on `PATH` to use FBX export.

## Docker image

The production image uses Python 3.11 slim and the official Blender 4.5.17
Linux x64 archive. The archive is verified against Blender's published SHA-256
manifest during the build. The final image runs as an unprivileged user and
does not include development dependencies or the Blender download archive.
The Blender archive currently targets `linux/amd64`.

From this directory, build and start the worker:

```sh
docker build -t image2print-mesh-worker .
docker run --rm -p 8000:8000 image2print-mesh-worker
```

The container serves `/health` on port 8000 and has a Docker health check for
that route. The API process starts without launching Blender; Blender is
started only when an FBX export is requested. For local development, install
`requirements-dev.txt` to include pytest. The production image installs only
`requirements.txt`.

## Endpoints

| Route | Purpose |
| --- | --- |
| `GET /health` | Service health check. |
| `POST /inspect` | Accepts a multipart `file` GLB, repairs and normalizes it, then returns dimensions, polygon count, watertight status, and printability warnings as JSON. |
| `POST /export/obj` | Repairs and exports an OBJ. |
| `POST /export/stl` | Repairs and exports an STL. |
| `POST /export/fbx` | Uses Blender to export an FBX with embedded textures. |

Uploads are limited to 50 MiB. OBJ and STL exports return HTTP 422 when the repaired mesh remains non-watertight.

## Repair and print normalization

`repair_mesh()` works on a copy. It welds close vertices using a tolerance relative to the mesh bounds, removes duplicate and degenerate faces, fills supported small holes, repairs face winding, and orients watertight components outward. Trimesh hole repair only supports some boundary shapes; it cannot close every mesh.

`normalize_for_printing()` returns a copy centered on X/Y, resting at Z=0, and uniformly scaled so its longest side is 100 mm. `dimensions_mm()` reads the final bounds after scaling, rather than inferring dimensions from the requested scale.

## Printability warnings

`process_for_printing()` combines repair, normalization, exact dimension measurement, and warning generation. The `/inspect` response contains:

```json
{
  "dimensionsMm": { "x": 100.0, "y": 75.0, "z": 50.0 },
  "polygonCount": 24000,
  "watertight": true,
  "printabilityWarnings": []
}
```

The warning array reports remaining boundary edges, edges shared by more than two faces, and sampled wall thickness below 1 mm. Thin-wall analysis samples 128 deterministic surface points and requires `rtree`. It is a general-purpose heuristic, not a material-specific print guarantee. Non-watertight meshes still produce edge warnings, but thickness is skipped because an inside surface cannot be determined reliably.

## Module and test notes

`processor.py` also exposes GLB loading, manifold checks, OBJ/STL serialization, file export helpers, and Blender-based FBX conversion. `blender_export.py` is the Blender-side import/export script.

Run the unit suite with `python -m pytest -q` from this directory. It covers GLB loading, watertightness, hole and normal repair, export round trips, health data, and route registration.
