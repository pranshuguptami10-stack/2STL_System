# Developer guide

Use [the documentation index](README.md) to open focused engineering guides. This page covers repository setup and where to find the main code.

## Requirements

- Node.js and npm for the root Vite app and `apps/web`.
- Python 3.10 or newer for `services/mesh-worker`.
- Blender on `PATH` to use the mesh worker's FBX endpoint.
- PostgreSQL, S3-compatible object storage, a fal.ai API key, and a publicly reachable HTTPS URL to run the web job flow.

## Start the browser converter

From the repository root:

```sh
npm ci
npm run dev
```

Other root commands: `npm test`, `npm run build`, and `npm run preview`.

## Start the Next.js app

From `apps/web`, copy `.env.example` to `.env`, set the required service credentials, then run:

```sh
npm ci
npm run dev
```

Run `npm run db:migrate` after configuring `DATABASE_URL`. See [job lifecycle](../apps/web/docs/job-lifecycle.md) and [database migrations](../apps/web/docs/migrations.md).

## Start the mesh worker

From `services/mesh-worker`, install `requirements.txt` into a Python environment and run `uvicorn main:app --reload`. Read the [mesh worker guide](../services/mesh-worker/README.md) for endpoints and Blender setup requirements.

## Source map

- `src/app/` and `src/components/`: root browser workflow and UI.
- `src/features/image-processing/`: crop, masks, contours, and local segmentation.
- `src/features/modeling/`: extrusion, profile generation, and mesh validation.
- `src/features/projects/`: LocalStorage project persistence.
- `apps/web/src/app/`: Next.js pages and API routes.
- `apps/web/src/db/` and `apps/web/lib/`: Drizzle schema, database, and object storage helpers.
- `packages/shared/`: persisted job and preset types.
- `services/mesh-worker/`: FastAPI routes, trimesh processor, and Blender script.

For deeper implementation notes, see [architecture](architecture.md), [image processing](image-processing.md), [geometry](geometry.md), and [projects and errors](projects-and-errors.md).
