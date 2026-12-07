# Image2Print: Production Model Plan

## 1. Purpose

This document proposes how to recreate Image2Print from scratch as a dependable production product. It records the current product behavior, defines a target architecture, recommends a team working model, and lays out a delivery sequence with measurable release gates.

The plan assumes the product remains a browser-based tool for turning a 2D image into a dimensionally controlled, printable 3D model. The primary production path is local-first: image pixels and geometry stay on the user's device. Cloud accounts, shared projects, or server-side processing can be added later as explicit product capabilities, not as hidden dependencies.

## 2. Project understanding

Image2Print is currently a client-only React and TypeScript application. It has no application backend or user account system. The main user flow is:

1. Load a PNG, JPEG, or WebP image, currently capped at 15 MB.
2. Crop and prepare a silhouette using threshold controls or optional local AI segmentation.
3. Review and approve the exact prepared silhouette.
4. Set physical dimensions and generate an extrusion or a rounded/tapered profile approximation.
5. Inspect the result in a Three.js viewer and export validated STL or OBJ geometry.
6. Optionally save a reduced-image project in browser LocalStorage.

Image processing and optional BEN2 segmentation run in the browser. Segmentation uses ONNX Runtime Web in a worker and downloads a pinned model artifact on demand. Mesh creation is based on contours from a selected view. The multi-view workflow provides references and profile controls, but it does not fuse views or infer hidden depth. Export coordinates are millimeters. Strict topology, dimension, winding, and intersection checks are an important product boundary: invalid geometry should not be exportable.

The current implementation already has useful foundations: TypeScript strict mode, feature-oriented folders, typed pipeline errors, a worker for expensive AI work, explicit silhouette approval, geometry validation, and focused tests for image processing, modeling, persistence, and errors. The main redesign opportunity is to turn the large application workflow into explicit domain services and state transitions, and to make storage, compute limits, model delivery, accessibility, and operational quality production-grade.

## 3. Product principles

- **Trust the output:** show the exact mask used to create the model; explain dimensions and units; block invalid exports.
- **Local by default:** keep source imagery local, and clearly identify any remote asset download. Never upload images without a deliberate user action and a clear explanation.
- **Make work recoverable:** preserve the editable project state, identify unsaved changes, and report storage limitations before data is lost.
- **Progressive capability:** threshold processing and silhouette extrusion must work without AI, an account, or a server.
- **Be honest about reconstruction:** describe the result as a silhouette-based solid or profile approximation unless a future depth-reconstruction capability is built and validated.
- **Bound compute:** large images, long inference, and complex contours need cancellation, progress, memory safeguards, and actionable limits.
- **Measure real outcomes:** track reliability and performance using privacy-preserving operational metrics that do not contain image pixels or project contents.

## 4. Target production experience

### Initial production scope

The first production release should deliver the current essential loop with stronger reliability:

- Image import, crop, threshold preparation, optional local AI, and a reviewable mask.
- Silhouette extrusion with explicit dimensions, unit conversion, scale, and aspect-ratio controls.
- A clearly labeled profile approximation with rounding and taper controls.
- Interactive preview, mesh validation, and STL/OBJ export.
- Local project saving with recovery, schema migration, and user-visible storage status.
- Accessible interactions, useful failure recovery, and a guided sample project.

Treat view fusion, arbitrary sculpting, collaborative editing, cloud sync, and automated printability repair as separate product bets. They materially expand technical and support risk and should not be implied by the current multi-view approximation.

### Product decisions to resolve before implementation

1. Is the target a web app only, or should the first release also be installable as a desktop/PWA experience?
2. Is cloud project sync a launch requirement? If yes, define account ownership, encryption, retention, deletion, and sharing rules before choosing a backend.
3. What browsers, minimum hardware, maximum image dimensions, mesh size, and inference wait time are supported?
4. Is local AI essential to the core experience, or a best-effort optional enhancement? Identify its license, artifact source, update policy, and fallback behavior.
5. Which export formats and printer/slicer workflows are launch-critical, and what does “print ready” mean for the product?

Recommended default: ship a web-first local-first application, with threshold processing always available, AI explicitly optional, local projects by default, and no promise of full 3D reconstruction.

## 5. Proposed system architecture

Keep the UI thin and isolate deterministic product logic from browser APIs. Use domain modules with explicit inputs and outputs; treat worker and storage boundaries as adapters.

```text
Web UI (React)
  ├─ Workspace flow and accessible controls
  ├─ Preview / viewer adapter (Three.js)
  └─ Application commands and state machine
       ├─ Image preparation domain
       │    ├─ decode / normalize / crop
       │    ├─ threshold and cleanup
       │    └─ contour extraction
       ├─ Segmentation adapter → worker → ONNX runtime / model artifact
       ├─ Modeling domain
       │    ├─ contour validation and nesting
       │    ├─ extrusion / profile generation
       │    └─ mesh validation and dimension checks
       ├─ Export adapters (STL, OBJ; later formats by contract)
       └─ Project repository interface
            ├─ IndexedDB adapter (local production default)
            └─ optional cloud adapter (future)

Static hosting / CDN
  ├─ versioned web application assets
  └─ versioned AI model assets with integrity metadata
```

### Architectural boundaries

- **Application workflow:** model the process as explicit states such as `empty`, `image-loaded`, `preparing`, `review-required`, `approved`, `generating`, `ready`, and `failed`. Commands produce state transitions; stale async work is canceled or ignored by operation identity. Avoid a single component owning file IO, image compute, geometry, persistence, export, and routing.
- **Image domain:** use typed image and mask records with dimensions, color/alpha policy, crop, and provenance. Keep contour tracing deterministic and testable without React. Make resolution limits and simplification tolerance named policy values.
- **AI adapter:** define a provider contract so local ONNX inference can be replaced or disabled without changing the editor. Include model version, source, checksum, license, runtime compatibility, and expected input/output format. Keep model loading, inference, cancellation, and progress in the worker boundary.
- **Modeling domain:** keep mesh generation and validation independent of UI. Return a geometry result plus structured warnings and metrics. Treat a failed validation as a typed result; do not allow UI state to manufacture an exportable model.
- **Viewer and export:** the Three.js viewer is a presentation adapter. Export from the same validated geometry used for preview. Keep visual texture overlays outside exported geometry unless an explicit future relief feature is built.
- **Persistence:** use a repository interface and versioned project schema. IndexedDB is a better fit than LocalStorage for image-bearing projects. Make migrations explicit and preserve the original project if a migration fails. Save only committed project data and indicate save status.
- **Optional cloud boundary:** if sync is approved, add an API and identity layer behind the repository contract. Define authorization, quotas, deletion, export, encryption, retention, and outage behavior before exposing sync in the UI.

### Suggested source layout

```text
src/
  app/                  routes, command handlers, workflow state machine
  features/
    image-editor/       crop and preparation UI
    segmentation/       provider contract and worker adapter
    modeling/           pure contour and mesh domain
    projects/            repository interface and project workflows
    export/              format serializers and download handling
  platform/
    browser/             canvas, file, worker, download adapters
    persistence/         IndexedDB and schema migrations
    telemetry/           privacy-filtered diagnostics
  components/            reusable accessible UI
  shared/                contracts, result types, validation helpers
tests/
  unit/ integration/ browser/ fixtures/
```

The names are a starting point, not a requirement to split every function into a new package. Keep modules cohesive and boundaries justified by change, testing, or runtime isolation.

## 6. Recommended working paradigms

### 6.1 Vertical slices with explicit acceptance criteria

Organize delivery around complete user outcomes: “prepare and approve a silhouette,” “generate a correctly sized solid,” and “reopen a saved project.” Each slice includes UI, domain behavior, failure handling, docs, and evidence. Avoid long phases where UI, engine, and persistence are built independently without an integrated path.

### 6.2 Contracts first at expensive boundaries

Define stable contracts for processed masks, contours, generated models, validation results, worker messages, and persisted projects before parallel implementation. Include version fields where data can outlive a browser session. Keep serialized worker and storage data plain and transferable; keep Three.js objects inside the modeling/viewer runtime.

### 6.3 Single source of truth and explicit transitions

Represent each user operation as a command and each async operation as a tracked job with an ID, cancellation signal, progress, and terminal result. Derive whether generation/export/save is enabled from validated workflow state. This reduces scattered booleans and stale combinations of flags.

### 6.4 Deterministic core, adapters at the edge

Keep image-to-mask transformations and geometry decisions reproducible. Inject browser canvas, worker, clock, storage, and download behavior through adapters where needed. This improves unit tests, reproducible bug reports, and the ability to replace the UI framework or AI runtime later.

### 6.5 Risk-driven quality gates

Spend the most verification effort on geometry validity, dimension accuracy, data recovery, worker cancellation/staleness, browser memory, and export interoperability. Add tests at unit, integration, and real-browser levels; use a small curated fixture corpus with expected masks and mesh invariants. Do not use image contents in telemetry or issue artifacts without consent.

### 6.6 Lightweight decision records

Record material decisions (local vs cloud storage, model artifact source, supported browser matrix, mesh tolerance, export semantics) as short architecture decision records with context, options, decision, consequences, owner, and review trigger. Revisit them when product assumptions change.

### 6.7 Definition of done

A slice is done when behavior and failure states are covered, accessibility and responsive behavior are reviewed, performance is measured against stated limits, docs are updated, observability contains no sensitive content, and the production build can be reproduced from the lockfile. Reviews should include product behavior and data handling, not only code style.

## 7. Production quality attributes and controls

| Area | Production approach |
| --- | --- |
| Performance | Run segmentation and potentially expensive contour/mesh operations off the main thread. Use progress, cancellation, chunking, and measured limits. Avoid unbounded image and mesh allocations. Establish budgets for startup, preview responsiveness, inference, and generation on agreed reference hardware. |
| Reliability | Use typed operation results, explicit retryability, stale-job protection, cleanup of object URLs and GPU resources, and safe fallback to threshold tracing. Persist recoverable project state at clear commit points. |
| Geometry trust | Validate input contours and final mesh; assert dimensions, manifold edge incidence, winding, connected components, degeneracy, and intersections. Include export round-trip checks using independent parsing or slicer fixtures for supported formats. |
| Security and privacy | Validate file type by decoded content as well as extension/MIME; cap file bytes, pixel count, contour complexity, and compute time. Keep CSP restrictive; pin dependencies and model assets; verify model artifact checksums. Never log image data, data URLs, masks, or project names by default. |
| Storage | Prefer IndexedDB for local projects, with schema versions, migration tests, quota handling, clear deletion controls, and import/export backup. Clearly say that local data is device/browser-specific. |
| Accessibility | Keyboard-operable upload/crop/settings/export, labeled controls, visible focus, live progress announcements, reduced-motion support, and a non-canvas description of errors and validation status. Do not rely on color alone. |
| Compatibility | Publish a supported browser/OS matrix and test WebGL availability, worker modules, WASM/SIMD behavior, download behavior, and storage quotas. Provide a useful capability check and degraded mode. |
| Operations | Host immutable hashed assets behind a CDN; separate application releases from large model artifacts; use staged rollout and rollback. Monitor client error rates and performance with sampled, privacy-filtered metadata. Provide a support bundle that requires explicit user review before sharing. |
| Dependencies | Keep a lockfile, automated dependency/security review, license inventory for code and model weights, and a documented upgrade cadence. Validate model/runtime compatibility before releasing either independently. |

### Suggested initial service objectives

Confirm these with product and user research before making them public commitments:

- Core threshold workflow is usable without network access after the app is loaded.
- No source image or derived mask leaves the device by default.
- For supported inputs on reference hardware, the UI stays responsive during long work and provides visible progress or cancellation.
- Every downloadable model has passed the release validation suite and matches requested dimensions within a documented tolerance.
- Project save/open reports success only after durable storage completes; storage failure never silently discards the current working state.

## 8. Data and error model

### Main domain records

- `SourceImage`: decoded dimensions, normalized asset reference, format, and file metadata needed for display; never log pixel content.
- `PreparationSettings`: crop, threshold or segmentation provider/version, cleanup, and color/alpha interpretation.
- `PreparedSilhouette`: binary mask reference, contour set, source/settings revision, and diagnostics.
- `ModelSpecification`: requested dimensions in canonical millimeters, profile parameters, and source silhouette revision.
- `GeneratedModel`: geometry, computed bounds, triangle count, validation report, and warnings.
- `Project`: versioned editable inputs and references to stored assets; generated geometry should be regenerated unless a documented compatibility need justifies storing it.

### Error handling

Keep stable error codes and pipeline stages, but separate user recovery guidance from internal diagnostics. Include a correlation/job ID and safe metadata such as stage, elapsed time, dimensions, counts, and runtime capability. Do not collect source bytes, pixels, data URLs, raw project content, or personally identifying names. Define retry, cancel, and fallback behavior for each stage.

## 9. Delivery roadmap

### Phase 0: Product and technical discovery

- Confirm target users, first-release promise, supported platform, and the meaning of print-ready.
- Decide launch scope and define the non-goals for multi-view and depth reconstruction.
- Inventory model/license obligations, file and geometry limits, privacy expectations, and reference hardware.
- Capture current behavior with acceptance examples and representative image fixtures.
- Produce architecture decision records for storage, AI assets, deployment, and project format.

**Exit:** approved product scope, measurable quality targets, supported-browser proposal, and signed-off project/worker/domain contracts.

### Phase 1: Reliable core engine

- Rebuild image normalization, crop, threshold, cleanup, and contour extraction as a deterministic engine.
- Rebuild silhouette extrusion and mesh validation behind a typed API.
- Establish golden fixtures and invariant-based geometry tests.
- Add bounded inputs and benchmarks for image size, contour complexity, triangle count, memory, and run time.

**Exit:** engine produces deterministic results for the fixture set; invalid contours and meshes fail with stable diagnostics; valid outputs meet dimension tolerances.

### Phase 2: Guided browser application

- Build the workflow state machine and accessible editor around the engine.
- Add worker execution, cancellation, progress, stale-result protection, and cleanup.
- Add Three.js preview, dimensions, profile controls, and validated STL/OBJ export.
- Keep threshold flow fully usable if AI loading or inference fails.

**Exit:** end-to-end browser workflows pass on the supported matrix, with keyboard and screen-reader review and no main-thread freeze on agreed workloads.

### Phase 3: Durable local projects and production release

- Add IndexedDB project storage, versioning, migrations, quota UX, delete, and backup/import.
- Publish immutable application assets and separately versioned model artifacts with integrity checks.
- Add privacy-filtered error/performance telemetry and a support diagnostic export.
- Add browser automation for critical paths, release smoke checks, staged deployment, and rollback.

**Exit:** tested update/migration and storage-failure paths; release process can be reproduced and rolled back; monitoring and support runbooks exist.

### Phase 4: Optional cloud capabilities (only if validated)

- Add sign-in, cloud project repository, sync conflict semantics, account export/deletion, quotas, and sharing only after a privacy/security review.
- Add a server API only for capabilities that cannot or should not run locally. Keep local editing and export functional during service outages.
- Revisit encryption, retention, regional hosting, abuse controls, and support access before launch.

**Exit:** threat model, privacy terms, recovery/ownership behavior, and operational ownership are approved and tested.

## 10. Test and release strategy

- **Unit:** mask math, contour tracing, nesting, triangulation, units, migrations, and validation rules.
- **Property/invariant:** generated meshes preserve bounds, positive volume, manifold edges, consistent winding, and no degenerate or duplicate faces for valid inputs.
- **Golden fixtures:** versioned synthetic and consented images with expected masks/contours; review fixture changes as product behavior changes.
- **Integration:** worker protocol, progress, cancellation, model loading errors, storage quota, save/open migration, and export output.
- **Browser end-to-end:** upload through export, project reopen, keyboard navigation, narrow viewport, unavailable WebGL, offline threshold mode, and interrupted AI load.
- **Compatibility:** run critical cases on each supported browser and OS; include low-memory and GPU-unavailable conditions.
- **Release:** dependency and license review, model checksum verification, build reproducibility, smoke test, staged rollout, and rollback rehearsal.

Release blockers should include broken project migration, unbounded main-thread work, mismatch between requested and generated dimensions, a mesh accepted despite failed validation, export corruption, a privacy leak, or an inaccessible critical action.

## 11. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Users expect true 3D reconstruction from several drawings | Name the capability as a silhouette/profile approximation in onboarding and controls; make reconstruction a separately scoped product and technical project. |
| Large local AI download or slow CPU inference harms conversion | Keep AI optional, load on demand, show download size/progress, support cancel/retry, cache responsibly, and retain threshold fallback. Publish tested hardware expectations. |
| Browser storage quota or eviction loses projects | Use IndexedDB, detect quota errors, show local-only status, offer project backup/export, and never report a save before commit. |
| Pathological contours cause slow generation or memory pressure | Bound image pixels and contour/triangle complexity, run expensive work away from UI, cancel jobs, benchmark worst cases, and return a recovery-focused error. |
| Correct-looking preview hides invalid or dimensionally wrong geometry | Revalidate at generation and export boundaries; show bounds and validation summary; test serialized files independently. |
| Model artifact changes break inference or licensing | Pin immutable revisions, verify checksums, track licenses, and release model/runtime compatibility as a tested pair. |
| Cloud features weaken the privacy promise | Keep cloud opt-in and behind a repository boundary; complete threat, retention, deletion, and access reviews before implementation. |

## 12. Recommended first decisions and next work

1. Confirm web-first, local-first as the launch direction and decide whether installable PWA behavior is in scope.
2. Set supported browsers, minimum hardware, maximum pixels/triangles, acceptable generation latency, and geometric tolerances.
3. Decide whether local AI is part of launch and confirm model weights/runtime redistribution and hosting rights.
4. Select IndexedDB project format and define import/export backup behavior.
5. Write the workflow state machine and contracts for preparation, worker jobs, generated models, validation reports, and projects.
6. Build the core engine and browser app as vertical slices with the quality gates above.

The current project is a useful functional prototype and source of behavior, but the production rebuild should treat reliability, recovery, capability limits, and truthful product framing as first-order design requirements alongside the conversion algorithm.
