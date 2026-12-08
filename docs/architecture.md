# Project architecture

Image2Print has three related parts with separate runtime boundaries. The Vite
converter is the complete local flow today: it takes an image, builds a model,
and exports it. The Next.js workspace handles cloud job submission and model
preview, but the checked-in mesh worker still lacks the endpoint that would
complete cloud conversion end to end.

## Repository parts

| Part | Purpose | Current boundary |
| --- | --- | --- |
| Root Vite app (`src/`) | Prepare a 2D image, generate an extruded mesh in the browser, preview it, and export STL/OBJ. | Uses browser canvas, local model inference, Three.js, and LocalStorage. It does not call the backend services. |
| Next.js app (`apps/web/`) | Workspace shell, PostgreSQL job records, S3-compatible storage, fal.ai job submission, and authenticated worker handoff. | Has its own uploader and 3D viewer. It dispatches generated GLBs to `${MESH_WORKER_URL}/convert` and accepts worker callbacks, but the checked-in worker does not yet implement that endpoint. |
| Shared types (`packages/shared/`) | Job status and preset contracts shared by the web app and Drizzle schema. | Does not contain browser converter geometry types. |
| Mesh worker (`services/mesh-worker/`) | GLB repair and inspection, print normalization, OBJ/STL export, Blender-based FBX conversion, and S3 artifact upload helpers. | Runs as a standalone FastAPI service. It exposes `/inspect` and direct export routes. `storage.py` sets S3 content types and attachment filenames, but no current worker route invokes it. The checked-in worker still does not implement the Next.js `/convert` contract. |

## Main data flows

### Browser converter

The user selects an image, crops and prepares a silhouette, reviews the exact mask, and approves it. The browser builds and validates geometry from the contour, then downloads STL or OBJ locally. The Three.js viewer has wireframe, neutral clay matcap, and bounding-box inspection controls plus polygon and watertightness stats. Projects and image settings are stored in browser LocalStorage.

### Next.js job service

`ImageUploader` submits multipart form data to `POST /api/jobs`. The server validates and stores the image, creates a queued PostgreSQL row, then submits preset-specific Hi3D settings to fal.ai. The row advances to `generating`. fal's signed webhook verifies the request and a job-scoped token, then advances successful jobs to `converting` and dispatches `{ jobId, glbUrl, preset, callbackUrl }` to the mesh worker. The authenticated worker callback stores artifact URLs and metadata and advances the job to `ready`; provider or worker errors become `failed`.

The first successful submission sets an HttpOnly browser-session cookie. `GET /api/jobs` uses it to list the newest ten jobs for that browser session; the workspace uses this list to switch between recent generations. `GET /api/jobs/[id]` returns one job's status, assets, metadata, timestamps, and a legacy `outputUrl` alias.

### Mesh worker

The standalone worker's `/inspect` route repairs and print-normalizes an uploaded GLB, then returns final millimeter dimensions and printability warnings. Repair removes duplicate/degenerate faces, welds close vertices, fills supported holes, and fixes winding. The warning array reports remaining boundary/non-manifold edges and sampled thin walls below 1 mm. OBJ/STL routes use the same repair path and reject meshes that remain non-watertight. The FBX route runs Blender headlessly to import GLB and export FBX with embedded image textures.

The worker's `storage.py` helper uploads GLB, OBJ, FBX, and STL files with
format-specific S3 `ContentType` and `ContentDisposition` metadata. The
standalone routes still stream their exports directly; the helper awaits the
future `/convert` upload workflow. `scripts/verify_stl.py` checks generated
STL files for NaN/non-finite vertices and positive signed volume.

## Production integration boundary

The Next.js service authenticates fal callbacks, dispatches successful GLB URLs to `${MESH_WORKER_URL}/convert`, and accepts worker asset URLs and metadata at `/api/webhooks/worker`. The checked-in FastAPI worker exposes health, direct GLB inspection, and export endpoints, but not the `/convert` callback contract; a compatible worker deployment is required to complete cloud job processing. The root Vite converter still does not create cloud jobs.
