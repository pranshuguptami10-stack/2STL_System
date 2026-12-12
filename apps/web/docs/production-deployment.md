# Production deployment

Use this guide to configure the Next.js app, mesh worker, and model-object
storage for a production deployment. Keep real credentials in Vercel's
environment settings or your worker platform's secret manager. Do not commit
populated `.env` files.

## Environment variables

Copy the variable names from [`apps/web/.env.example`](../.env.example) and
`services/mesh-worker/.env.example`. The templates contain no localhost
endpoints or sample credentials.

| Variable | Configure in | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Web app | PostgreSQL connection string. |
| `APP_URL` | Web app | Public HTTPS origin used for fal callbacks, for example `https://your-project.vercel.app`. |
| `MESH_WORKER_URL` | Web app | Public HTTPS base URL for the worker. |
| `WEBHOOK_SECRET` | Web app and worker deployment | Same high-entropy secret on both services; at least 32 characters. |
| `FAL_KEY` | Web app | fal.ai API key; server-side only. |
| `S3_BUCKET`, `S3_REGION` | Web app and worker if it uploads | Bucket name and region. |
| `S3_ENDPOINT` | Web app and worker when using R2 or compatible storage | HTTPS S3 API endpoint. Leave blank for AWS S3. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Web app and worker when static keys are used | Credentials for the bucket. On AWS, prefer an attached IAM role and leave these blank. |
| `S3_FORCE_PATH_STYLE` | Web app | Set `true` when required by the S3-compatible provider; AWS S3 normally uses `false`. |
| `FAL_MODEL_ID` | Web app (optional) | fal.ai model identifier; defaults to the Hi3D v3.0 image-to-3D model. |
| `NODE_ENV` | Hosting platform | Platform-managed runtime mode; production behavior requires `production`. |

The worker also accepts the standard AWS credential-chain variables
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, and
`AWS_REGION`. On platforms with workload identity, leave static credentials
unset and allow the AWS SDK to use its role/provider chain. Do not configure
only one access key field.

The optional `apps/web/scripts/test-fal.ts` smoke check reads `FAL_KEY`,
`FAL_MODEL_ID`, `FAL_TEST_IMAGE_URL`, `FAL_POLL_INTERVAL_MS`, and
`FAL_TEST_TIMEOUT_MS`. `apps/web/scripts/e2e-test.ts` reads `DATABASE_URL`,
`E2E_BASE_URL`, `E2E_IMAGE_PATH`, `E2E_ALLOW_PAID_GENERATIONS`,
`E2E_TIMEOUT_MS`, and `E2E_POLL_INTERVAL_MS`. `E2E_BASE_URL` must be set
explicitly; both scripts are operational checks and their optional variables
do not need to be set for a normal deployment.

For Cloudflare R2, use the account's S3 API endpoint, the bucket's region
value (`auto` where required by the provider), and an R2 access key. Set path
style according to the endpoint/client combination and verify access with
`GET /api/health`.

## Set bucket CORS for Three.js

The page origin must be allowed to fetch the GLB and any external textures
from the object-storage host. Presigned URLs authorize access to private
objects; CORS separately tells the browser that your app may read the
response. Keep the origin restricted to the production domain. Do not set
`AllowedOrigins` to `*` for private model assets.

1. Replace `https://your-project.vercel.app` in the appropriate policy file
   with the exact production origin from Vercel. Include the scheme, but no
   path or trailing slash. Add a separate origin for a custom domain if the
   app is served from both.
2. Apply `infra/storage/s3-cors.json` to AWS S3, or
   `infra/storage/r2-cors.json` to an R2 bucket.
3. Keep `GET` and `HEAD` enabled. `GET` is used by GLTFLoader; `HEAD` is used
   by the export panel to read artifact sizes. The exposed headers let browser
   code read object size and range metadata.
4. Confirm the bucket access policy still keeps private objects private.
   CORS does not make an object public or grant storage permissions.

### AWS S3

From a shell with AWS credentials that can update the bucket CORS policy:

```sh
aws s3api put-bucket-cors \
  --bucket "$S3_BUCKET" \
  --cors-configuration file://infra/storage/s3-cors.json
aws s3api get-bucket-cors --bucket "$S3_BUCKET"
```

The S3 policy follows the bucket CORS JSON format. AWS still applies the
bucket's IAM policy when serving objects.

### Cloudflare R2

In Cloudflare, open **R2 Object Storage → bucket → Settings → CORS Policy**,
paste the JSON from `infra/storage/r2-dashboard-cors.json`, and save it. Or
apply the Wrangler-format file:

```sh
npx wrangler r2 bucket cors set "$S3_BUCKET" --file infra/storage/r2-cors.json
npx wrangler r2 bucket cors list "$S3_BUCKET"
```

R2 may take a short time to propagate a policy. If a custom domain or CDN is
in front of the bucket, purge cached objects after changing CORS so clients
receive the new response headers.

### Verify the browser response

Use a real model object URL and the exact deployed origin:

```sh
curl -i -H "Origin: https://your-project.vercel.app" "https://your-object-url/model.glb"
```

The response should include `Access-Control-Allow-Origin` matching the
application origin and a successful object status. Then load the model in the
production viewer and check the browser Network panel for both the GLB and
texture requests. A valid signed URL can still fail in a browser if CORS is
missing or the URL has expired.

## Deep health check

`GET /api/health` checks PostgreSQL, S3 bucket access, and
`MESH_WORKER_URL/health` concurrently. It returns HTTP 200 when all three
checks pass and HTTP 503 if any dependency is unavailable. The response only
contains each dependency's `ok` or `error` status; detailed errors stay in the
server logs.

The web app needs database connectivity, S3 `HeadBucket` access, and network
access to the worker from its runtime. Grant the web app identity the minimum
bucket permissions it needs, including permission for the bucket access
check. The mesh worker's existing `/health` route checks that its API process
is responding; it does not validate a `/convert` pipeline.

## Structured logs

Web API route logs use one JSON object per line with a timestamp, severity,
event name, and safe context fields. Error records include a redacted message
and stack. They omit request bodies, image data, presigned URLs, and secrets.
Filter on `event` in the Vercel or worker platform log viewer. Do not add
credentials, signed URLs, or raw user uploads to log context.

## Deployment checklist

- Set production environment values in the hosting platform; leave secret
  variables blank in committed templates.
- Set `APP_URL` and `MESH_WORKER_URL` to HTTPS production origins.
- Set the same `WEBHOOK_SECRET` on the app and worker.
- Apply the S3 or R2 CORS policy with your exact Vercel origin.
- Run migrations before accepting jobs.
- Verify `GET /api/health` returns 200 after deployment.
- Load a GLB with textures in the production viewer and check for CORS errors.
- Confirm the deployed mesh worker supports the `/convert` callback contract
  before testing full cloud job generation.
