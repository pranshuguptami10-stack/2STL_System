# Image-to-3D job lifecycle

The Next.js app owns upload validation, persistence, fal.ai queue submission, and status reporting. Its API routes are under `src/app/api/`.

## Required configuration

Set these server-side environment variables before accepting jobs:

- `DATABASE_URL`: PostgreSQL connection string.
- `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; optionally `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE` for compatible object stores.
- `FAL_KEY`: fal.ai API key. Never expose this through a `NEXT_PUBLIC_` variable.
- `APP_URL`: canonical public origin of the deployment, without a path. Production must use HTTPS and be reachable by fal.ai webhooks.
- `FAL_MODEL_ID`: optional model override; defaults to `hitem3d/hi3d/v3.0/image-to-3d`.

Apply the database migrations before deploying the API: see [migration guide](migrations.md). `apps/web/.env.example` has local development values; a local-only URL cannot receive production fal webhooks.

## API

| Route | Behavior |
| --- | --- |
| `POST /api/jobs` | Accepts `multipart/form-data` fields `image` and optional `preset` (`game_asset` or `3d_print`). Validates PNG/JPEG/WebP format, a 10 MiB limit, and image signatures. Stores the source image, creates the job row, submits fal work, then returns `{ "jobId": "…" }` with HTTP 202. |
| `GET /api/jobs/[id]` | Accepts a UUID and returns the job status, preset, timestamps, error (when failed), and a short-lived `outputUrl` after completion. Unknown jobs return 404. |
| `POST /api/webhooks/fal` | Receives fal completion notices, verifies the ED25519 signature and timestamp, stores a returned GLB in private object storage, and updates the job. |

The legacy `POST /api/uploads` route can mint a direct-to-storage upload URL. The current `ImageUploader` uses multipart submission to `POST /api/jobs` instead.

## State flow

```text
queued → generating → processing → completed
                   ↘             ↘ failed
```

`queued` is persisted before fal submission. Once fal accepts the request, the API stores its request ID and updates the row to `generating`. A signed webhook claims the row as `processing` to prevent concurrent duplicate deliveries. Successful GLB storage moves it to `completed`; fal or output-processing failures move it to `failed` with an error message.

The `game_asset` preset requests textures and PBR maps. The `3d_print` preset requests geometry without textures. Both currently use the same Hi3D model endpoint and output GLB files.

## Operations and limitations

- Keep fal, database, and S3 credentials on the server. Presigned GET URLs returned for output are bearer links; they expire and should not be logged or persisted by clients.
- Webhook delivery must reach the exact HTTPS URL configured as `APP_URL/api/webhooks/fal`; fal does not follow redirects. The handler verifies signatures against fal's JWKS and caches keys for at most 24 hours.
- fal may retry webhooks. Processing is idempotent for a job already claimed or completed.
- The endpoint currently has no user authentication, per-user quotas, or duplicate-submission idempotency key. Add those before exposing it to untrusted public traffic.
- Queue completion currently stores the GLB in S3; it does not dispatch the result to `services/mesh-worker` yet.

See the [official fal queue](https://fal.ai/docs/documentation/model-apis/inference/queue), [webhook](https://fal.ai/docs/documentation/model-apis/inference/webhooks), and [Hi3D model schema](https://fal.ai/models/hitem3d/hi3d/v3.0/image-to-3d/api) documentation for upstream behavior.
