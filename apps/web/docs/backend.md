# Backend utilities

## PostgreSQL and Drizzle

`src/db/schema.ts` is the Drizzle source of truth. It defines `job_records` and a PostgreSQL `job_status` enum. The shared `JobRecord` contract in `packages/shared` is imported by the schema and checked against Drizzle's inferred row type at compile time. `lib/db.ts` creates a lazy server-only PostgreSQL client; it requires `DATABASE_URL` when a server feature first imports it.

Run `npm run db:generate -- --name <change>` to generate a checked-in migration in `migration/`, review it, then run `npm run db:migrate` against the target database. Do not use schema push against shared or production databases. The app build does not connect to PostgreSQL.

## Presigned object storage

`lib/storage.ts` is server-only. `createPresignedUpload` returns a short-lived S3-compatible PUT URL and the exact `Content-Type` header the uploader must send. It creates opaque keys under `jobs/<uuid>/input/`; it does not make objects public. `createPresignedDownload` returns a short-lived GET URL for a stored object. `POST /api/uploads` remains available for clients using direct-to-storage uploads; `POST /api/jobs` currently accepts multipart form data and stores the input image server-side before creating the job.

Configure `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Set `S3_ENDPOINT` for MinIO, Cloudflare R2, or another compatible service; path-style access defaults on when an endpoint is set. Treat the returned signed URL as a bearer credential and avoid logging it.

## fal.ai CLI smoke test

Run `npm run test:fal` from `apps/web`. The standalone `scripts/test-fal.ts` uses Node's `fetch`, sends `Authorization: Key …`, submits the Hi3D v3.0 image-to-3D model to fal's queue API, polls the `status_url` returned by submit, fetches the `response_url`, and prints `GLB_URL=...` when the request completes. It defaults to fal's documented example image; pass a public image URL as the first argument or set `FAL_TEST_IMAGE_URL`.

Set `FAL_KEY` in `.env` or the shell. Do not put it in a `NEXT_PUBLIC_` variable or call this paid inference script during builds or CI unless a metered integration test is explicitly intended. The queue protocol and model schema are documented in [fal's queue API](https://fal.ai/docs/documentation/model-apis/inference/queue) and [Hi3D v3.0 API](https://fal.ai/models/hitem3d/hi3d/v3.0/image-to-3d/api).

## Image upload and job creation

`components/ImageUploader.tsx` validates PNG, JPG, and WebP files up to 10 MiB, previews them locally, and lets the user choose the `game_asset` or `3d_print` preset. It sends multipart form data to `POST /api/jobs`. The endpoint validates the form with Zod and image signatures, uploads the private image object, inserts a queued row, submits the Hi3D request to fal's queue with `APP_URL/api/webhooks/fal`, records the fal request ID, and advances the job to `generating`. Game assets request textures and PBR maps; 3D print jobs request geometry without textures. It returns the job ID without waiting for generation to finish. `GET /api/jobs/:id` returns current status and output/error details.

The signed fal webhook verifies the request signature, stores a returned GLB in private S3 storage, and advances jobs to `completed` or `failed`. Storage credentials, `DATABASE_URL`, `FAL_KEY`, and a publicly reachable HTTPS `APP_URL` must be configured in production. Run the migration before deploying the updated job preset/status schema. fal.ai's queue supports `webhookUrl` submissions and webhook delivery retries; handlers must be idempotent. See [fal queue documentation](https://fal.ai/docs/documentation/model-apis/inference/queue) and [webhook signature guidance](https://fal.ai/docs/documentation/model-apis/inference/webhooks).
