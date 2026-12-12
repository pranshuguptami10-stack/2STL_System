# Image2Print web workspace

This is a standalone Next.js app with a workspace UI, generation job API, and
3D viewer. It is separate from the browser-based Vite converter at the
repository root.

## Start locally

From `apps/web`:

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The viewer loads
`/public/sample.glb` when no generated model is selected.

## Configure backend services

Copy `.env.example` to `.env` and add the database, object storage, fal.ai,
webhook, and worker settings needed for the flow you are developing. See the
[backend guide](docs/backend.md) and [job lifecycle](docs/job-lifecycle.md)
for the complete variable list and service behavior.

Generate and apply database migrations with:

```sh
npm run db:generate -- --name describe_change
npm run db:migrate
```

## Generation and exports

The job API uses separate fal.ai settings for `game_asset` and `3d_print`,
limits generation attempts per IP and browser session, and lists the ten most
recent jobs for that session. Ready jobs show GLB, FBX, OBJ, and STL download
cards. Failed jobs can be retried from the export drawer.

The web app sends generated GLBs to a worker `/convert` endpoint. The
checked-in FastAPI worker supports direct GLB inspection and export, but does
not yet implement `/convert`; completing the cloud flow requires a compatible
worker service. See the [worker contract](docs/worker-contract.md).

## fal.ai smoke check

`npm run test:fal` submits the documented Hi3D v3.0 example request. It
requires `FAL_KEY` and may incur model usage charges. To use a different image
URL:

```sh
npm run test:fal -- https://example.com/image.png
```

Read the [smoke test guide](docs/fal-smoke-test.md) before running it.

## End-to-end integration check

`npm run test:e2e` concurrently submits five jobs (three `game_asset`, two
`3d_print`), watches each database status transition, and verifies the ready
job API response plus its GLB, FBX, OBJ, and STL download URLs. It uses
`E2E_IMAGE_PATH` for a local PNG, JPG, or WebP fixture. The test needs a
configured database, fal.ai, S3-compatible storage, and a deployed worker that
implements the `/convert` callback contract.

It can submit paid generations. The script refuses to run unless you set the
explicit opt-in:

```sh
E2E_ALLOW_PAID_GENERATIONS=1 E2E_IMAGE_PATH=./fixtures/e2e.png npm run test:e2e
```

In PowerShell:

```powershell
$env:E2E_ALLOW_PAID_GENERATIONS = '1'
$env:E2E_IMAGE_PATH = '.\fixtures\e2e.png'
npm run test:e2e
```

Set `E2E_BASE_URL` to an explicit deployed or local app origin before running
the E2E test. `E2E_TIMEOUT_MS` and
`E2E_POLL_INTERVAL_MS` can tune the completion deadline and state polling.
See [the job lifecycle guide](docs/job-lifecycle.md) for the full setup.

## More guides

- [Backend overview](docs/backend.md)
- [Production deployment](docs/production-deployment.md): environment
  variables, S3/R2 CORS, deep health check, and structured logs.
- [Job lifecycle, limits, and presets](docs/job-lifecycle.md)
- [Database migrations](docs/migrations.md)
- [Mesh worker contract](docs/worker-contract.md)
