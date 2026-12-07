# Image2Print Developer Guide

This guide describes the app's structure, image-to-mesh pipeline, validation rules, export path, and local development workflow.

## Technology and requirements

- React and TypeScript for the interface and application state.
- Vite for development and production bundling.
- Three.js, React Three Fiber, and Drei for geometry, serialization, and the viewport.
- Browser Canvas APIs for local image processing; ONNX Runtime Web runs optional local segmentation in a worker.
- Vitest is the project test runner.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

The app is client-side. It has no application backend, credentials, or conversion service.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/app/App.tsx` | Workspace, upload, settings, model lifecycle, export, and project actions. |
| `src/features/image-processing/imageProcessing.ts` | Canvas decode, crop, threshold mask, contour tracing, cleanup, and prepared previews. |
| `src/features/image-processing/aiSegmentation.ts` | Lazy worker client, request/progress handling, and local inference errors. |
| `src/features/image-processing/segmentation.worker.ts` | On-demand pinned BEN2 download and ONNX Runtime Web inference. |
| `src/features/modeling/geometry.ts` | Contour validation, triangulation, extrusion/profile generation, mesh validation, and dimension checks. |
| `src/components/ModelViewer.tsx` | Three.js scene, lighting, grid, camera, and orbit controls. |
| `src/features/projects/projects.ts` | Local project persistence and record checks. |
| `src/shared/errors/pipelineErrors.ts` | Stable pipeline stages, error codes, diagnostics, and user-facing reporting. |
| `src/shared/types.ts` | Shared image, dimensions, project, and contour types. |

## Pipeline and product boundaries

1. The browser validates supported image MIME types and the 15 MB upload limit.
2. Crop and threshold settings feed the same canvas path. Images are downsampled to a bounded contour resolution; transparent pixels are composited against white.
3. Optional local AI reads the selected pixels in the browser, sends them to a worker, and fetches the pinned BEN2 model artifact on demand. Only model bytes leave the device. The returned confidence mask feeds the contour cleanup path.
4. The user reviews and approves the prepared silhouette. A setting change invalidates approval.
5. `generateModel` makes a dimensioned extrusion. `generateProfileModel` makes a rounded/tapered approximation from the same selected footprint; it is not a multi-view reconstruction.
6. Mesh validation runs before a model can become exportable. Export checks the same validated geometry and serializes it directly.
7. STL uses millimeter coordinates. Viewer-only source color is not part of STL/OBJ geometry.

Keep the distinction between a silhouette extrusion and full 3D reconstruction explicit. Do not bypass mesh validation to enable an export.

## Mesh validation and export

Validation checks edge incidence and direction, duplicate and degenerate triangles, connected shells and vertex fans, winding/volume, triangle intersections, and requested bounds. Invalid geometry is rejected at generation and checked again at export. Regression cases should assert those invariants for every valid solid and a specific rejection for invalid input.

STL and OBJ must serialize the already validated geometry. Do not regenerate geometry inside the exporter or apply a second unit conversion.

## Local project storage

Projects are browser-local and device-specific. Keep storage schemas versioned and validate imported records before opening. Do not persist AI model bytes or segmentation masks. Storage failures should be shown as failures, not reported as successful saves.

## Diagnostics and privacy

Pipeline errors should carry stage, stable code, user message, and safe operation metadata. Never add image pixels, data URLs, masks, or project contents to diagnostics. When adding a pipeline stage, update the stage registry and cover its error mapping.
