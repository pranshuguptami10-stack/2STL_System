# Project architecture

Image2Print currently contains three related but independent applications. Only the original Vite converter is a complete user-facing conversion flow today.

## Repository parts

| Part | Purpose | Current boundary |
| --- | --- | --- |
| Root Vite app (`src/`) | Prepare a 2D image, generate an extruded mesh in the browser, preview it, and export STL/OBJ. | Uses browser canvas, local model inference, Three.js, and LocalStorage. It does not call the backend services. |
| Next.js app (`apps/web/`) | Workspace shell, PostgreSQL job records, S3-compatible storage, fal.ai job submission, and authenticated worker handoff. | Has its own uploader and 3D viewer. It dispatches generated GLBs to `${MESH_WORKER_URL}/convert` and accepts worker callbacks, but the checked-in worker does not yet implement that endpoint. |
| Shared types (`packages/shared/`) | Job status and preset contracts shared by the web app and Drizzle schema. | Does not contain browser converter geometry types. |
| Mesh worker (`services/mesh-worker/`) | GLB repair, print normalization, OBJ/STL export, and Blender-based FBX conversion. | Runs as a standalone FastAPI service. The Next.js job flow now dispatches to a configurable `/convert` service and accepts authenticated callbacks; the checked-in FastAPI service still needs that orchestration contract implemented. |

## Main data flows

### Browser converter

The user selects an image, crops and prepares a silhouette, reviews the exact mask, and approves it. The browser builds and validates geometry from the contour, then downloads STL or OBJ locally. Projects and image settings are stored in browser LocalStorage.

### Next.js job service

`ImageUploader` submits multipart form data to `POST /api/jobs`. The server validates and stores the image, creates a queued PostgreSQL row, then submits an asynchronous Hi3D request to fal.ai. The row advances to `generating`. fal's signed webhook verifies the request and a job-scoped token, then advances successful jobs to `converting` and dispatches `{ jobId, glbUrl, preset, callbackUrl }` to the mesh worker. The authenticated worker callback stores artifact URLs and metadata and advances the job to `ready`; provider or worker errors become `failed`. `GET /api/jobs/[id]` returns status, assets, metadata, and a legacy `outputUrl` alias.

### Mesh worker

The standalone worker accepts GLB uploads. OBJ/STL routes repair supported holes and normals, then reject meshes that remain non-watertight. The FBX route runs Blender headlessly to import GLB and export an FBX with embedded image textures. Print normalization is available as a geometry helper; it is not automatically applied by the HTTP routes.

## Production integration boundary

The Next.js service authenticates fal callbacks, dispatches successful GLB URLs to `${MESH_WORKER_URL}/convert`, and accepts worker asset URLs and metadata at `/api/webhooks/worker`. The checked-in FastAPI worker currently exposes health and direct export endpoints, but not the `/convert` callback contract; a compatible worker deployment is required to complete cloud job processing. The root Vite converter still does not create cloud jobs.
