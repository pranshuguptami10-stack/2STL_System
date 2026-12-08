# Developer guide

Image2Print is a small monorepo with multiple apps and services. Start with
the [architecture guide](architecture.md) if you are unsure which part to
change. The browser converter, Next.js workspace, and mesh worker can be
developed independently.

## Requirements

- Node.js and npm for the Vite app and Next.js app.
- Python 3.10 or newer for the mesh worker.
- Blender on `PATH` for local FBX export, or use the worker's Docker image.
- PostgreSQL, S3-compatible storage, fal.ai credentials, and a public HTTPS
  callback URL for live cloud job processing.

The cloud services are optional when working on the browser converter.

## Browser converter

From the repository root:

```sh
npm ci
npm run dev
```

Useful commands:

```sh
npm test       # Run the browser converter tests
npm run build  # Build the Vite app for production
npm run preview
```

## Next.js workspace

The workspace has its own package and environment file. From `apps/web`:

```sh
cp .env.example .env
npm install
npm run dev
```

Set the database, object storage, fal.ai, webhook, and worker values described
in [the job lifecycle guide](../apps/web/docs/job-lifecycle.md). Apply database
migrations with `npm run db:migrate`. See [migration notes](../apps/web/docs/migrations.md)
before changing the schema.

## Mesh worker

For local development, from `services/mesh-worker`:

```sh
python -m venv .venv
# Activate .venv, then:
pip install -r requirements-dev.txt
uvicorn main:app --reload
```

This installs the worker and its test tools. Use `python -m pytest -q` to run
its tests. Blender must be available on `PATH` to exercise FBX export. For a
container build and runtime setup, see the [mesh worker guide](../services/mesh-worker/README.md).

To verify an exported STL for non-finite vertices and positive volume, run:

```sh
python scripts/verify_stl.py /path/to/model.stl
```

The worker's `storage.py` helper applies the S3 content type and attachment
filename to GLB, OBJ, FBX, and STL uploads. Configure `S3_BUCKET` and AWS
credentials before using it; see the [mesh worker guide](../services/mesh-worker/README.md#s3-artifact-uploads).

## Source map

| Path | Responsibility |
| --- | --- |
| `src/app/`, `src/components/` | Browser converter workflow and interface |
| `src/features/image-processing/` | Image preparation, masks, contours, and local segmentation |
| `src/features/modeling/` | Extrusion, profile generation, and mesh validation |
| `src/features/projects/` | Browser-local project persistence |
| `apps/web/src/app/` | Next.js pages and API routes |
| `apps/web/src/db/`, `apps/web/lib/` | Database schema and storage helpers |
| `packages/shared/` | Web job and preset types |
| `services/mesh-worker/` | FastAPI routes, trimesh processing, and Blender export |
| `docs/` | User guides and engineering notes |

## More detail

- [Architecture and service boundaries](architecture.md)
- [Image processing](image-processing.md)
- [Geometry and exports](geometry.md)
- [Projects and errors](projects-and-errors.md)
- [Web API lifecycle](../apps/web/docs/job-lifecycle.md)
