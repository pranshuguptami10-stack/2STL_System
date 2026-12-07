# Image-to-3D job lifecycle

The Next.js app owns upload validation, persistence, fal.ai queue submission, and status reporting. Its API routes are under `src/app/api/`.

## Required configuration

Set these server-side environment variables before accepting jobs:

- `DATABASE_URL`: PostgreSQL connection string.
- `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; optionally `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE` for compatible object stores.
- `FAL_KEY`: fal.ai API key. Never expose this through a `NEXT_PUBLIC_` variable.
- `APP_URL`: canonical public origin of the deployment, without a path. Production must use HTTPS and be reachable by fal.ai webhooks.
- `WEBHOOK_SECRET`: at least 32 random characters, shared with the mesh worker for authenticated callbacks.
- `MESH_WORKER_URL`: base URL for the mesh worker; the app posts conversions to `${MESH_WORKER_URL}/convert`.
- `FAL_MODEL_ID`: optional model override; defaults to `hitem3d/hi3d/v3.0/image-to-3d`.

Apply the database migrations before deploying the API: see [migration guide](migrations.md). `apps/web/.env.example` has local development values; a local-only URL cannot receive production fal webhooks.

## API

| Route | Behavior |
| --- | --- |
| `POST /api/jobs` | Accepts `multipart/form-data` fields `image` and optional `preset` (`game_asset` or `3d_print`). Validates PNG/JPEG/WebP format, a 10 MiB limit, and image signatures. Stores the source image, creates the job row, submits fal work, then returns `{ "jobId": "…" }` with HTTP 202. |
| `GET /api/jobs/[id]` | Accepts a UUID and returns status, preset, asset URLs, metadata, timestamps, and any error. Unknown jobs return 404. |
| `POST /api/webhooks/fal` | Receives fal completion notices, verifies a job-scoped `WEBHOOK_SECRET` token plus fal's ED25519 signature, changes the job to `converting`, and dispatches the GLB URL to the mesh worker. |
| `POST /api/webhooks/worker` | Authenticates the worker with `Authorization: Bearer <WEBHOOK_SECRET>`, validates the final artifact URLs and metadata, and changes the job to `ready` (or `failed`). |

The workspace's `useJobPolling(jobId)` hook polls immediately and then every 2.5 seconds. Network and server errors use exponential backoff capped at 30 seconds; terminal states stop polling. It maps API status `ready` (and legacy `completed`) to UI status `READY` and uses `assets.glbUrl` for the viewer. The progress stepper maps `queued`, `generating`, and `converting` to its in-progress labels.

The legacy `POST /api/uploads` route can mint a direct-to-storage upload URL. The current `ImageUploader` uses multipart submission to `POST /api/jobs` instead.

## State flow

```text
queued → generating → converting → ready
   └────────────── fal error ─────→ failed
                         └ worker error → failed
```

`queued` is persisted before fal submission. Once fal accepts the request, the API stores its request ID and updates the row to `generating`. A fal callback is authenticated both with fal's signature and a per-job HMAC token derived from `WEBHOOK_SECRET`. On success, the API moves the job to `converting` and posts `{ jobId, glbUrl, preset, callbackUrl }` to `${MESH_WORKER_URL}/convert`. The worker processes asynchronously and posts its result to `callbackUrl` with the shared bearer secret. A successful result must include `assets.glbUrl`; the handler stores all returned URLs and metadata and sets `ready`. Worker failures can report `status: "FAILED"` and `errorMessage` to move the job to `failed`.

The `game_asset` preset requests textures and PBR maps. The `3d_print` preset requests geometry without textures. Both currently use the same Hi3D model endpoint and output GLB files.

## Operations and limitations

- Keep fal, database, storage, and webhook credentials server-side. Do not log the job-scoped fal webhook token or worker bearer header.
- Configure artifact hosting to permit browser `GET` from the web app origin so the GLTF loader can fetch `assets.glbUrl`.
- Webhooks must reach the exact URL `APP_URL/api/webhooks/fal` and `APP_URL/api/webhooks/worker`; fal does not follow redirects.
- fal may retry delivery. A job in `converting` may be dispatched again, so the worker must deduplicate conversion requests by `jobId` and make callbacks safe to retry.
- The endpoint currently has no user authentication, per-user quotas, or duplicate-submission idempotency key. Add those before exposing it to untrusted public traffic.
- The mesh worker is maintained separately. Its `/convert` handler must implement this request/callback contract; see [worker integration contract](worker-contract.md).

See the [official fal queue](https://fal.ai/docs/documentation/model-apis/inference/queue), [webhook](https://fal.ai/docs/documentation/model-apis/inference/webhooks), and [Hi3D model schema](https://fal.ai/models/hitem3d/hi3d/v3.0/image-to-3d/api) documentation for upstream behavior.
