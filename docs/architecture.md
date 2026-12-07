# Project architecture

Image2Print currently contains three related but independent applications. Only the original Vite converter is a complete user-facing conversion flow today.

## Repository parts

| Part | Purpose | Current boundary |
| --- | --- | --- |
| Root Vite app (`src/`) | Prepare a 2D image, generate an extruded mesh in the browser, preview it, and export STL/OBJ. | Uses browser canvas, local model inference, Three.js, and LocalStorage. It does not call the backend services. |
| Next.js app (`apps/web/`) | Workspace shell, PostgreSQL job records, S3-compatible storage, and fal.ai job submission. | Has its own uploader and 3D viewer. It does not currently invoke the mesh worker. |
| Shared types (`packages/shared/`) | Job status and preset contracts shared by the web app and Drizzle schema. | Does not contain browser converter geometry types. |
| Mesh worker (`services/mesh-worker/`) | GLB repair, print normalization, OBJ/STL export, and Blender-based FBX conversion. | Runs as a standalone FastAPI service and is not called by either UI. |

## Main data flows

### Browser converter

The user selects an image, crops and prepares a silhouette, reviews the exact mask, and approves it. The browser builds and validates geometry from the contour, then downloads STL or OBJ locally. Projects and image settings are stored in browser LocalStorage.

### Next.js job service

`ImageUploader` submits multipart form data to `POST /api/jobs`. The server validates and stores the image, creates a queued PostgreSQL row, then submits an asynchronous Hi3D request to fal.ai. The row advances to `generating`; the signed fal webhook stores the GLB and advances it to `completed` or `failed`. `GET /api/jobs/[id]` returns current state and a temporary output URL when complete.

### Mesh worker

The standalone worker accepts GLB uploads. OBJ/STL routes repair supported holes and normals, then reject meshes that remain non-watertight. The FBX route runs Blender headlessly to import GLB and export an FBX with embedded image textures. Print normalization is available as a geometry helper; it is not automatically applied by the HTTP routes.

## Production integration boundary

The Next.js service and mesh worker are not connected: completed fal jobs are stored as GLB files, but no worker dispatch or output handoff exists yet. The root converter also does not create cloud jobs. Keep these boundaries explicit in product copy until an orchestration layer connects them.
