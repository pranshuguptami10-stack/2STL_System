# Image2Print Developer Guide

This guide describes the app's structure, image-to-mesh pipeline, validation rules, export path, and local development workflow.

## Technology

- React and TypeScript for the interface and application state.
- Vite for local development and production bundling; Tailwind CSS is included in the styling toolchain.
- Three.js for indexed geometry and STL/OBJ serialization, with React Three Fiber and Drei for the viewport.
- The browser Canvas API for pixel processing and silhouette extraction; no OpenCV runtime or external service is required.
- Vitest for geometry, image-processing, persistence, and export regressions.
- A separate Next.js App Router shell in `apps/web`, using Tailwind, Drizzle ORM, PostgreSQL, and S3-compatible presigned-storage utilities.
- A standalone FastAPI service in `services/mesh-worker`, using trimesh for GLB repair and OBJ/STL export, with pytest coverage.

## Requirements and commands

Install dependencies and run the Vite development server:

```sh
npm install
npm run dev
```

Other project commands:

```sh
npm test       # Vitest regression suite
npm run build  # TypeScript project build and Vite production bundle
npm run preview
```

The original Vite converter remains client-side and does not require an application server. The Next.js shell and mesh worker are separate backend-capable parts of the repository; they are not yet connected to the original Vite conversion workflow.

## Source layout

| File | Responsibility |
| --- | --- |
| [`src/app/App.tsx`](../src/app/App.tsx) | Application workflow and page composition; upload checks; processing state; dimension/unit/scale handling; model lifecycle; STL/OBJ export; project save/open/delete. |
| [`src/features/image-processing/imageProcessing.ts`](../src/features/image-processing/imageProcessing.ts) | Browser-canvas processing, crop application, threshold mask creation, contour cleanup/tracing, and prepared previews. |
| [`src/features/image-processing/aiSegmentation.ts`](../src/features/image-processing/aiSegmentation.ts) | Lazy module-worker client, request/progress handling, and typed local inference errors. |
| [`src/features/image-processing/segmentation.worker.ts`](../src/features/image-processing/segmentation.worker.ts) | On-demand BEN2 model download, ONNX Runtime Web/WASM inference, and confidence-mask resizing. |
| [`src/features/modeling/geometry.ts`](../src/features/modeling/geometry.ts) | Contour validation and nesting, polygon triangulation, indexed extrusion, rounded/tapered profile generation, mesh validation, and requested-dimension checks. |
| [`src/components/ModelViewer.tsx`](../src/components/ModelViewer.tsx) | React Three Fiber scene, viewer-only cropped image texture overlay, lighting, grid, camera presets, and orbit controls. |
| [`src/features/projects/projects.ts`](../src/features/projects/projects.ts) | LocalStorage reads/writes and persisted-project schema checks. |
| [`src/shared/types.ts`](../src/shared/types.ts) | Shared image, dimension, project, and point types. |
| [`apps/web/src/db/schema.ts`](../apps/web/src/db/schema.ts) | Drizzle PostgreSQL schema for persisted conversion jobs. |
| [`packages/shared/src/job-record.ts`](../packages/shared/src/job-record.ts) | Shared `JobRecord` and job-status contract used by the database schema. |
| [`apps/web/lib/db.ts`](../apps/web/lib/db.ts) | Server-only PostgreSQL client and Drizzle instance. |
| [`apps/web/lib/storage.ts`](../apps/web/lib/storage.ts) | S3-compatible presigned PUT/GET URL utilities. |
| [`apps/web/scripts/test-fal.ts`](../apps/web/scripts/test-fal.ts) | Standalone fal.ai Hi3D queue smoke-test CLI. |
| [`apps/web/migration/`](../apps/web/migration/) | Drizzle SQL migrations and schema snapshots. |
| [`services/mesh-worker/main.py`](../services/mesh-worker/main.py) | FastAPI health and GLB-to-OBJ/STL endpoints. |
| [`services/mesh-worker/processor.py`](../services/mesh-worker/processor.py) | GLB loading, watertightness checks, repair, and mesh exporters. |
| [`services/mesh-worker/tests/test_processor.py`](../services/mesh-worker/tests/test_processor.py) | pytest coverage using a generated trimesh box primitive. |
| [`tests/features/image-processing/imageProcessing.test.ts`](../tests/features/image-processing/imageProcessing.test.ts) | Binary-mask and image-derived silhouette regression cases. |
| [`tests/features/modeling/geometry.test.ts`](../tests/features/modeling/geometry.test.ts) | Extrusion topology, shell intersections, dimensions, and STL regression cases. |
| [`tests/features/projects/projects.test.ts`](../tests/features/projects/projects.test.ts) | Local project storage validation and failure handling. |`r`n| [`tests/shared/errors/pipelineErrors.test.ts`](../tests/shared/errors/pipelineErrors.test.ts) | Pipeline error wrapping and diagnostic reporting. |

## End-to-end data flow

1. The workspace validates the selected file type and 15 MB size limit, then reads it as a data URL.
2. The user can draw a normalized crop rectangle over the source image. `processImage` applies that crop before downsampling and thresholding. Crop selection, image settings, and cleanup settings are saved with local projects.
3. In threshold mode, an effect in `App.tsx` calls `processImage` when the image or processing settings change. In AI mode, **Create seed with local AI** reads the same selected crop using `readCroppedImageData`, then sends its pixel buffer to a lazy module worker. Request IDs and image/crop checks prevent stale worker results from replacing a newer selection.
4. The worker downloads the pinned BEN2 ONNX artifact on demand, reports streamed download progress, and runs it with `onnxruntime-web/wasm`. It resizes RGB input to 1024 × 1024, runs the model, normalizes/resizes the confidence output to the crop dimensions, and returns a grayscale mask. Image pixels are processed locally and never included in the model request; only model bytes are fetched. The browser may cache the model response, but persistence is browser-dependent.
5. `processImage` creates a bounded browser canvas, computes alpha-composited luminance, applies brightness/contrast and foreground polarity, thresholds pixels, repairs diagonal contacts, traces contours, splits repeated-vertex boundary loops, filters degenerate cycles, and only accepts a simplified contour if it remains simple. It then creates the outline overlay, black/white `maskPreviewUrl`, and a pre-outline cropped `texturePreviewUrl`. For a cached AI mask, `processSegmentationMask` applies the configured confidence cutoff/inversion and shared contour cleanup/preview path instead; it does not produce a source-color texture.
6. The user reviews the prepared mask and explicitly approves it. Any crop or image-setting change invalidates approval. The **Create 3D model** action remains disabled until a current result is approved.
7. On approval, the silhouette path calls `generateModel`; the multi-view profile path calls `generateProfileModel` with the same validated contour input plus the requested rounding and taper. The latter builds Three.js extrusions with supported holes, tapers the cross-sections along thickness, then checks the result with the same mesh validator. If beveling causes triangle intersections, it retries with progressively smaller bevels down to zero; only a candidate that passes full validation is returned, and a user-visible warning reports any reduction. In both paths, the selected outline controls the footprint; other view references are not automatically fused into a volumetric scan.
8. Generated geometry is validated before it is stored in app state. Any generation or validation error is surfaced in the workspace; invalid geometry cannot proceed to export.
9. `STLExporter` or `OBJExporter` serializes the same validated Three.js geometry. The STL exporter receives millimeter coordinates without a post-export unit conversion. The optional source-color overlay is a viewer plane masked by the prepared silhouette; it is not attached to export geometry and is not included in STL/OBJ.

The preparation engine is intentionally not a generative 3D reconstruction system. It prepares a printable 2D silhouette and displays the exact mask before extrusion; it cannot infer a complete sculptural object or hidden depth from a collage or single flat image.

Changing image settings or dimensions clears the previous model so the user must regenerate a mesh from the current inputs.

## Pipeline errors and diagnostics

Pipeline failures use `PipelineError` in [`src/shared/errors/pipelineErrors.ts`](../src/shared/errors/pipelineErrors.ts). Each failure records a stable stage, code, user-facing explanation, diagnostic message, and originating cause. The stage registry maps failures to a named component, so the UI and console identify the responsible part of the pipeline rather than reporting only a generic conversion error.

The libraries wrap errors close to their source while preserving an already-classified `PipelineError`. The application boundary calls `reportPipelineError`, which writes a structured `console.error` entry and stores the failure for the accessible `ErrorDialog`. The dialog shows the explanation, component, and code; workspace controls may also retain a concise inline message. Dismissing the dialog does not change validation or make a failed operation exportable.

| Stage | Component |
| --- | --- |
| `upload-validation`, `upload-read` | Image upload validation, image file reader |
| `image-decode`, `image-canvas`, `image-crop`, `threshold-mask` | Browser image decoder, canvas processor, interactive crop, threshold mask builder |
| `ai-model-download`, `ai-model-initialization`, `ai-inference`, `ai-seed-generation` | Local model downloader, BEN2 runtime, foreground segmenter, AI seed builder |
| `contour-tracing`, `outline-preview` | Contour tracer, outline preview renderer |
| `contour-validation`, `dimension-validation`, `polygon-triangulation`, `geometry-extrusion`, `mesh-validation`, `geometry-bounds` | Contour and dimension validators, polygon triangulator, extrusion generator, mesh validator, geometry bounds |
| `stl-export`, `obj-export` | STL exporter, OBJ exporter |
| `project-image-encoding`, `project-load`, `project-storage` | Project image encoder, project loader, local project storage |

Console reports include `stage`, `component`, `code`, `diagnostic`, `userMessage`, cause/stack information, and relevant operation context such as settings, dimensions, MIME type, and triangle count. Do not add image data, data URLs, or other sensitive content to `PipelineContext`; it is designed for metadata only. When adding a stage, update the `PipelineStage` union and `stageComponents` map together, then cover error wrapping and reporting with a focused test in [`tests/shared/errors/pipelineErrors.test.ts`](../tests/shared/errors/pipelineErrors.test.ts).

## Image processing

`imageProcessing.ts` downsamples the longest image side to at most 360 pixels for contour work. The original source is separately retained for the preview and project save. The optional `cropRegion` in `ImageSettings` uses normalized image coordinates and is validated before sampling. `readCroppedImageData` shares the same crop layout calculation with threshold processing so the worker and contour engine see the same selected region. Transparent pixels are composited against white when computing luminance so hidden RGB values in transparent pixels do not alter thresholding.

The AI path is optional and lazy: the worker is created only after the user requests segmentation, and the model is fetched from a pinned Hugging Face revision at that time. The runtime uses the WASM execution provider and single-thread mode; CPU inference may take several minutes. The worker explicitly imports the ONNX WASM asset URL so Vite development and production builds resolve the runtime binary consistently. Returned confidence values, including float16 model outputs, are normalized to 8-bit grayscale; the UI's mask cutoff and inversion turn them into the same binary mask format used by the threshold path. The host currently marks the model response `no-store`; the session's worker keeps its initialized model alive, but a reload may require a new download. The current model performs foreground segmentation, not depth estimation or 3D reconstruction. Do not send image pixels to the model host or persist the AI model/mask in project records.

The mask is a `Uint8Array`; foreground pixels are `1`. A diagonal-contact pass avoids ambiguous point-touching raster regions. Boundary edges are then walked into closed loops. Open boundaries produce an explicit error instead of being accepted as polygons. A closed-ring Ramer–Douglas–Peucker simplification uses a one-pixel tolerance to remove raster stair steps while retaining recognizable image features.

Contours are returned as point arrays. The cleanup level removes small contour loops and increases simplification tolerance conservatively; the level is bounded from 0 to 10. The prepared mask preview is filled from these same simplified contours with the even-odd rule, so the review shows the actual outline sent downstream. Their signed areas distinguish outer contours from holes in the preview; `geometry.ts` independently validates, normalizes, nests, and orients them before triangulation.

## Geometry and mesh validation

`generateModel(contours, dimensions)` expects positive finite millimeter dimensions. It:

1. Removes consecutive duplicate points and unnecessary collinear points.
2. Rejects degenerate, self-intersecting, or touching contours; determines nesting and hole depth; and normalizes winding.
3. Maps the combined silhouette bounds to the requested X/Y dimensions and extrudes symmetrically around Z=0 to the requested thickness.
4. Triangulates cap polygons, including holes. Near-collinear ears that would collapse receive a deterministic, very small perturbation; cap edges are split at other contour vertices to prevent T-junctions where a cap diagonal crosses an outline vertex.
5. Reuses indexed vertices and creates explicit top, bottom, and side-wall triangles.
6. Runs `validateMesh` and compares the resulting geometry bounding box to the requested dimensions.

`validateMesh` checks:

- Edge incidence: each undirected edge must be shared by exactly two faces, with opposing directions.
- Duplicate faces and zero-area/collapsed triangles.
- Connected components, per-vertex triangle fans, and per-shell signed volume/winding.
- Triangle intersections using a bounding-box sweep followed by triangle separating-axis checks.
- Total signed volume, which must be finite and positive.

The generated mesh is returned only if the validation result is valid and all three bounds match the requested dimensions within floating-point tolerance. Do not remove or bypass these checks to make export available.

`generateProfileModel(contours, dimensions, profile)` is the current guided multi-view approximation. It classifies the selected view contours, builds one Three.js `ExtrudeGeometry` per outer region with its immediate holes, applies rounded bevel segments, tapers cross-sections across Z, normalizes the bounds to the requested dimensions, and passes the result through `validateMesh`. Bevel retries only alter the requested rounding; they never bypass validation or alter final dimensions. If every candidate, including the zero-bevel extrusion, fails, generation remains blocked with the specific validation errors. A valid mesh with multiple disconnected shells remains exportable but carries a warning because the STL preserves those as separate solids. The model remains a single-view footprint extrusion with an editable profile, not a reconstruction that combines five silhouettes or estimates arbitrary hidden depth. Keep this limitation explicit in UI and documentation.

### Adding geometry regressions

Add focused cases in `tests/features/modeling/geometry.test.ts` or `tests/features/image-processing/imageProcessing.test.ts`. Existing coverage includes circles, rectangles, holes, nested islands, an eight-tooth gear, irregular raster silhouettes, diagonal mask contacts, overlapping and vertex-pinched shells, dimension bounds, and binary STL length. The high-resolution geometry test exercises generation and STL serialization at roughly 9,400 triangles.

For every new valid solid, check zero boundary/non-manifold edges, zero degenerate/duplicate faces, consistent winding, positive volume, and expected XYZ bounds. Invalid inputs should assert a specific rejection rather than weaken export validation.

## Dimensions and export

UI dimensions are entered in the selected unit; the workspace converts centimeters to millimeters and applies the overall percentage scale before calling `generateModel`. The returned geometry bounds are checked against those scaled millimeter values. STL therefore retains the app's millimeter coordinates; slicers should be configured to interpret STL units as millimeters.

The export controls are enabled only when a model exists. `exportModel` checks validation again, serializes the actual model geometry, creates a browser download, and reports errors in the workspace. Do not export preview images or regenerate geometry in the exporter.

## Projects and persistence

Projects are kept under the `image2print.projects.v1` LocalStorage key, with a 12-project cap. `shrinkForStorage` in `App.tsx` scales the saved source image to at most 1,200 pixels on its longest side and requests WebP encoding (the browser may fall back to PNG). `projects.ts` validates parsed records and refuses invalid data on save. Profile mode/settings are optional persisted fields for compatibility with older projects; separately uploaded view references and per-view collage crops stay in current app memory and are not saved. Storage failures are reported to the user rather than treated as successful saves.

When changing the `Project` type or saved fields, update `src/shared/types.ts`, the schema guard in `src/features/projects/projects.ts`, project open/save code in `src/app/App.tsx`, and the project tests together. Consider a versioned storage key or migration if the persisted schema becomes incompatible.

## Next.js backend utilities

The separate Next.js workspace is under `apps/web`. Its Drizzle schema models `JobRecord` from `packages/shared`; migration SQL and Drizzle snapshots are stored in `apps/web/migration`. Generate migrations with `npm run db:generate -- --name <change>` and apply committed migrations with `npm run db:migrate` after setting `DATABASE_URL`. `POST /api/jobs` validates multipart image input, stores the image, creates a queued record, submits fal.ai generation, and moves accepted work to `generating`; `GET /api/jobs/[id]` reads job status. The signed fal webhook stores completed GLBs and updates terminal job status. The workspace still needs the migration applied and production secrets configured before job submission is available.

`apps/web/lib/storage.ts` provides server-only, short-lived S3-compatible presigned upload and download URLs. These functions are utilities; no Next.js upload route currently calls them. Keep credentials server-side, and treat returned presigned URLs as bearer credentials.

`apps/web/scripts/test-fal.ts` submits the documented Hi3D v3.0 sample image to fal.ai's queue API, polls the returned status and result URLs, and prints the generated GLB URL. It requires `FAL_KEY` and may incur inference charges, so it is an explicit CLI smoke test rather than a build or routine CI step.

## Mesh worker service

The independent FastAPI service is under `services/mesh-worker`. Run it from that directory with `uvicorn main:app --reload`. `GET /health` reports service readiness. `POST /export/obj` and `POST /export/stl` accept a multipart field named `file` containing a `.glb`; uploads are limited to 50 MiB.

`processor.py` loads the GLB scene into a transformed trimesh, checks `mesh.is_watertight`, copies the mesh, calls `trimesh.repair.fill_holes`, and repairs winding/normals with `fix_normals` and `fix_inversion`. The API returns 422 if the mesh remains non-watertight after repair. Hole filling handles supported simple boundaries; it is not general self-intersection repair and does not guarantee printability.

Install `services/mesh-worker/requirements.txt` in a Python virtual environment and run `python -m pytest -q` from the service directory. The suite builds its primitive test mesh in memory; no test GLB fixture is required.

