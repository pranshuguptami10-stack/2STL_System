# Image-to-3D job lifecycle

The Next.js app validates uploads, stores job records, submits fal.ai inference, and reports job status. Its API routes are under `src/app/api/`.

## Configuration

Set these server-side environment variables before accepting jobs:

- `DATABASE_URL`: PostgreSQL connection string.
- `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`; optionally `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE` for compatible object storage.
- `FAL_KEY`: fal.ai API key. Never expose it through a `NEXT_PUBLIC_` variable.
- `FAL_MODEL_ID`: optional endpoint override; defaults to `hitem3d/hi3d/v3.0/image-to-3d`.
- `APP_URL`: canonical public origin. Production must use HTTPS and be reachable by fal.ai webhooks.
- `WEBHOOK_SECRET`: at least 32 random characters, shared with the mesh worker for authenticated callbacks.
- `MESH_WORKER_URL`: base URL for the worker used by the `/convert` dispatch.

Apply database migrations before deploying; see [Database migrations](migrations.md). Local example values are in `apps/web/.env.example`.

## Job API

| Route | Behavior |
| --- | --- |
| `POST /api/jobs` | Accepts multipart `image` and optional `preset`. Validates PNG/JPEG/WebP format, file signature, and the 10 MiB upload limit. Stores the image, creates a job, submits fal.ai work, and returns `{ "jobId": "…" }` with HTTP 202. |
| `GET /api/jobs` | Returns `{ "jobs": [...] }` with up to ten newest jobs for the current browser-session cookie. Responses are private and not cached. |
| `GET /api/jobs/[id]` | Returns one job's status, preset, asset URLs, metadata, timestamps, and any error. Unknown IDs return 404. |
| `GET /api/health` | Deep-checks PostgreSQL, S3 bucket access, and the worker `/health` route. Returns 200 when all pass or 503 when a dependency is unavailable. |
| `POST /api/jobs/[id]/retry` | Retries a failed job from the same browser session using its stored source image and original preset. Other statuses return 409. |
| `POST /api/webhooks/fal` | Verifies fal.ai's ED25519 signature and the job-scoped callback token, then dispatches successful results to the worker. |
| `POST /api/webhooks/worker` | Authenticates the worker bearer token, validates artifact URLs and metadata, and marks the job `ready` or `failed`. |

## fal.ai credit protection

`middleware.ts` applies a sliding one-hour window to generation submissions and retry submissions. The key combines the client IP with the `image2print_session` cookie, and each pair is limited to five attempts per hour. A rate-limited request returns HTTP 429 with `Retry-After` and rate-limit headers. If the in-memory limiter reaches its bucket cap, it fails closed with HTTP 503.

The current limiter is in-memory and scoped to one running Next.js process. It is best-effort on a multi-instance or serverless deployment because each instance has its own counter. Use a shared Redis-backed limiter for a deployment that needs a strict global quota. The ingress proxy must overwrite client-supplied IP forwarding headers for IP attribution to be reliable.

## Inference presets

Both presets use the Hi3D v3 image-to-3D endpoint and request GLB output. They differ in the inference settings:

| Preset | Texture and PBR | Resolution | Target faces |
| --- | --- | --- | ---: |
| `game_asset` | Enabled | `2048quality` | 2,000,000 |
| `3d_print` | Disabled | `2048master` | 5,000,000 |

The print preset favors geometry detail; the game preset includes PBR materials.

## Recent jobs in a browser session

After a job is persisted, the API sets the `image2print_session` cookie as HttpOnly, SameSite=Lax, and Secure in production. It is a browser-session cookie and has no fixed expiration. The job row stores its opaque session ID.

`GET /api/jobs` returns only jobs with the same session ID, ordered newest first and limited to ten. Existing rows without a session ID are not included. The workspace shows these recent jobs so the user can reopen a generation and resume polling it.

## Status flow and polling

```text
queued → generating → converting → ready
   └────────────── fal error ─────→ failed
                         └ worker error → failed
```

The row is created as `queued`. Once fal.ai accepts the request, its request ID is stored and status becomes `generating`. A signed fal callback advances a successful job to `converting` and posts `{ jobId, glbUrl, preset, callbackUrl }` to `${MESH_WORKER_URL}/convert`. If dispatch times out, the webhook retries up to two additional times with a short delay; HTTP 408 and 504 responses are treated as timeouts. The worker must deduplicate by `jobId` because a timed-out request may already have been accepted. The worker callback stores artifact URLs and metadata, then sets `ready`; errors set `failed`.

The `useJobPolling(jobId)` hook polls immediately, then every 2.5 seconds. Network/server errors use exponential backoff capped at 30 seconds, and polling stops at a terminal state. The viewer uses `assets.glbUrl` when the job is ready.

When a job is ready, **Export model** opens a drawer with GLB, FBX, OBJ, and STL cards. The worker may provide any subset of those artifact URLs; unavailable formats are shown as not generated. File sizes come from `metadata.assetSizesBytes` when supplied, or from the artifact's exposed `Content-Length`. Failed jobs open the same drawer with a retry action.

## Integration boundary and limits

The checked-in FastAPI mesh worker exposes `/inspect`, `/export/obj`, `/export/stl`, and `/export/fbx`; it does not currently implement the web app's `/convert` orchestration and callback contract. A compatible worker deployment is required to complete the cloud job flow. See [Worker callback contract](worker-contract.md).

The API has no account authentication, per-user quotas, or duplicate-submission idempotency key. fal.ai may retry callbacks, so the `/convert` worker must deduplicate by `jobId`. Keep credentials server-side and configure artifact hosting to allow browser access to returned assets.

## End-to-end integration check

Run `npm run test:e2e` from `apps/web` to submit five concurrent jobs across
both presets. The script observes each database transition from `queued` to
`generating`, `converting`, and `ready`, then checks that the job endpoint and
all four artifact URLs return HTTP 200 with non-zero content sizes.

Set `E2E_IMAGE_PATH` to a local PNG, JPG, or WebP fixture and explicitly set
`E2E_BASE_URL` to the app instance you intend to exercise. The script reads
`DATABASE_URL` and other service credentials from `.env` and times out after 30 minutes by default. The
deployed worker must implement `/convert` and make its S3 output URLs readable
to the test process. Since each run submits five fal.ai generations, execution
requires the explicit opt-in `E2E_ALLOW_PAID_GENERATIONS=1`.

```sh
E2E_ALLOW_PAID_GENERATIONS=1 E2E_IMAGE_PATH=./fixtures/e2e.png npm run test:e2e
```

In PowerShell, set `$env:E2E_ALLOW_PAID_GENERATIONS = '1'`,
`$env:E2E_BASE_URL = 'https://your-staging-domain.example'`, and
`$env:E2E_IMAGE_PATH = '.\fixtures\e2e.png'`, then run `npm run test:e2e`.
