# Image2Print

A browser-based 2D image to 3D-printable model converter. Image processing, geometry generation, preview, and export run locally. No account or application backend is required.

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

- [User Guide](./docs/user-guide.md)
- [Developer Guide](./docs/developer-guide.md)
