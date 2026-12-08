# Proof-of-concept readiness

**Snapshot: 8 December 2026.** This assessment compares checked-in code and local build/test results. It is evidence of implementation progress, not a claim that external services have been exercised in a live deployment.

## What is working

| Area | Evidence | Assessment |
| --- | --- | --- |
| Browser converter | Root test suite: **32 passed across 4 files**. Production Vite build succeeds. | Solid, independently usable local workflow. |
| Next.js workspace | Production build succeeds, including the workspace and API routes. | UI and server code compile together. |
| Job API | Routes support generation, status, recent session jobs, retry, direct upload URL, and provider/worker callbacks. Presets have separate inference settings; generation requests have an in-memory IP/session limit of five per hour. | Code is in place; live database/storage/provider behavior still depends on configuration and integration testing. The limiter is per process, not a shared global quota. |
| Mesh processing | FastAPI health, GLB inspection with normalized dimensions and printability warnings, and OBJ/STL/FBX export routes are implemented. | Standalone processing surface exists; `/convert` orchestration is still missing, and this update's worker changes have not been exercised by the Python test suite. |

The root production build reports a **1,096 kB minified JavaScript entry chunk** (306 kB gzip) and warns that it exceeds Vite's 500 kB chunk guideline. The ONNX WASM asset is about **14.85 MB** (3.84 MB gzip). These are concrete optimization items, not build failures.

## End-to-end connection map

```mermaid
flowchart LR
  subgraph Local[Standalone browser converter]
    U[User image] --> V[Vite app: prepare silhouette, generate mesh]
    V --> DL[Download STL or OBJ locally]
  end

  subgraph Web[Next.js cloud job flow]
    I[ImageUploader] --> J[POST /api/jobs]
    J -->|validate image| DB[(PostgreSQL: queued job)]
    J -->|store original| S3[(S3-compatible storage)]
    S3 -->|temporary image URL| FAL[fal.ai generation queue]
    J -->|submit request + signed callback URL| FAL
    FAL -->|signed completion webhook| FH[POST /api/webhooks/fal]
    FH -->|status: converting; dispatch GLB URL| CONVERT[POST MESH_WORKER_URL/convert]
    CONVERT -. endpoint missing in checked-in worker .-> MW[Mesh worker orchestration]
    MW -->|repair, normalize, export, store artifacts| ART[(Artifact storage)]
    MW -->|authenticated callback| WH[POST /api/webhooks/worker]
    WH -->|READY + URLs + metadata| DB
    DB --> POLL[GET /api/jobs/id via polling]
    POLL --> PREVIEW[Load returned GLB in viewer]
  end

  subgraph Mesh[Checked-in mesh worker today]
    GLB[GLB upload] --> HEALTH[GET /health]
    GLB --> INSP[POST /inspect: dimensions + printability warnings]
    GLB --> EXP[POST /export/obj or /export/stl]
    GLB --> BL[POST /export/fbx using Blender]
  end

  CONVERT -. requires compatible deployed implementation .-> MW
```

The standalone Vite flow and the cloud flow are separate products today. The cloud flow's key gap is that the checked-in FastAPI worker has direct export routes, but no `/convert` orchestration endpoint to fetch fal output, store final assets, and call the web app back.

## Still in progress before a connected PoC

1. **Complete the worker handoff:** implement and deploy `/convert` according to [the worker contract](../apps/web/docs/worker-contract.md), including retries, job deduplication, artifact storage, and callback delivery.
2. **Connect development services:** configure PostgreSQL, S3-compatible storage, fal.ai, a public HTTPS callback URL/tunnel, and the shared webhook secret. Apply database migrations before submitting jobs.
3. **Run live integration checks:** submit a real image, verify fal webhook delivery, worker conversion, persisted result URLs, polling, and browser preview. The paid fal flow has not been verified by the local build/tests.
4. **Add launch safeguards:** account authentication/authorization, per-user quotas, durable idempotency, private artifact access, retention/deletion, and operational monitoring are not implemented end to end. The current IP/session rate limiter is in-memory and does not provide a shared quota across multiple instances.
5. **Improve build size:** split the root app's large JavaScript chunk and review how the ONNX runtime/model assets are loaded.

## Verification performed for this snapshot

- `npm test` at repository root: **passed, 32 tests / 4 files**.
- `npm run build` at repository root: **passed**; Vite emitted a large-chunk warning.
- `npm run build` in `apps/web`: **passed**; Next.js produced the workspace and five API route handlers.
- `python -m pytest -q` in `services/mesh-worker`: **not run for this snapshot**. Install `services/mesh-worker/requirements-dev.txt` in its intended environment before running the suite.
- No live PostgreSQL, S3, fal.ai webhook, or remote worker round trip was performed for this assessment.
