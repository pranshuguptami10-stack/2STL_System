# Image2Print

Image2Print contains two separate ways to create and inspect 3D models:

- **Browser converter (`src/`)** — turns a prepared image silhouette into an
  extruded model. Image processing, preview, and STL/OBJ export run in your
  browser.
- **Web workspace (`apps/web/`)** — submits image-to-3D jobs to fal.ai, keeps
  recent jobs for the browser session, and displays generated GLB models.
- **Mesh worker (`services/mesh-worker/`)** — repairs, inspects, and exports
  uploaded GLB files with FastAPI, trimesh, and Blender.

These are related projects, but they are not yet one connected workflow. The
web workspace dispatches completed jobs to a `/convert` worker endpoint. The
checked-in mesh worker currently provides direct inspection and export routes,
but does not implement that orchestration endpoint. See the
[architecture guide](docs/architecture.md) for details.

## Run the browser converter

From the repository root:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Upload a PNG, JPG/JPEG, or WebP image up to
15 MB, prepare and approve its silhouette, set dimensions in millimeters or
centimeters, then generate and inspect the model. The viewer includes wire,
clay, and bounding-box controls. Validated models can be downloaded as STL or
OBJ. Projects are saved in this browser's local storage.

## Run the web workspace

The standalone Next.js app has its own setup and service configuration. Start
with the [web app guide](apps/web/README.md) and [job lifecycle guide](apps/web/docs/job-lifecycle.md).
Submitting jobs requires PostgreSQL, S3-compatible storage, fal.ai credentials,
and a reachable webhook URL. fal.ai requests may incur usage charges.

## Run the mesh worker

Use the [mesh worker guide](services/mesh-worker/README.md) for local setup,
Docker build instructions, endpoints, and GLB repair behavior. FBX export uses
headless Blender.

## Repository map

```text
src/                    Browser converter (Vite + React)
apps/web/               Separate Next.js workspace and job API
packages/shared/        Job and preset types shared with the web app
services/mesh-worker/   FastAPI GLB inspection and export service
tests/                  Browser converter tests
docs/                   User guides and engineering documentation
```

## Documentation

- [Documentation index](docs/README.md)
- [User guide](docs/user-guide.md)
- [Developer guide](docs/developer-guide.md)
- [Project architecture](docs/architecture.md)
