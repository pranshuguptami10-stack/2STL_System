# Image2Print

Image2Print is a multi-part image-to-3D project. The existing Vite browser converter keeps image preparation, geometry generation, preview, and STL/OBJ export on the device. The repository also includes a Next.js workspace shell in `apps/web`, shared job types in `packages/shared`, PostgreSQL/S3/fal.ai backend utilities for that web app, and a standalone FastAPI mesh worker in `services/mesh-worker`.

## Run locally

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Use `npm test` for tests and `npm run build` for a production build.

## Modules

```text
src/
  app/                 Application workflow and page composition
  components/          Reusable viewer and error-dialog UI
  features/
    image-processing/  Canvas contours, local AI client, and segmentation worker
    modeling/          Extrusion, profile generation, validation, STL-ready geometry
    projects/          LocalStorage project persistence
  shared/
    errors/            Typed pipeline errors and diagnostics
    types.ts           Shared application data types
  main.tsx             React entry point
  styles.css           Global application styling
apps/web/               Next.js App Router shell, Drizzle schema, storage utilities, migrations
packages/shared/        Shared job record contract
services/mesh-worker/   FastAPI GLB repair, print normalization, and OBJ/STL/FBX export
tests/
  features/            Image, geometry, and project tests
  shared/errors/       Pipeline error tests
docs/                  User and developer guides
```

## Workflow

1. Upload a PNG, JPG/JPEG, or WebP image (up to 15 MB).
2. Crop and prepare a silhouette using threshold controls or local AI.
3. Set length, width, and extrusion thickness in mm or cm.
4. Generate and inspect the model in the interactive Three.js viewport.
5. Export validated binary STL or OBJ, or save the project locally.

The converter is designed for clear, high-contrast silhouettes. Mesh validation checks edge incidence and winding, vertex fans, duplicate and degenerate faces, disconnected shells, self-intersections, orientation, and volume. STL coordinates are in millimeters; invalid meshes cannot be exported.

## Guides

- [Documentation index](./docs/README.md)
- [User Guide](./docs/user-guide.md)
- [Developer Guide](./docs/developer-guide.md)

## Mesh worker

The standalone FastAPI mesh processing service lives in [`services/mesh-worker`](./services/mesh-worker/README.md). It exposes `GET /health`, `POST /export/obj`, `POST /export/stl`, and `POST /export/fbx`; Blender must be installed for FBX conversion.

## Next.js workspace

The App Router shell and its database, object-storage, and fal.ai utilities live in [`apps/web`](./apps/web/README.md). Its viewer starts with `/sample.glb`; the backend utilities and mesh worker are separate parts and are not yet wired into the original browser converter.
