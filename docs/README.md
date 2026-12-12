# Documentation

Choose the guide for the part of Image2Print you are using or changing.

## Using the browser converter

- [User guide](user-guide.md): topic index for preparing images, creating
  models, using the viewer, exporting, and troubleshooting.
- [Geometry and exports](geometry.md): model types, validation, dimensions,
  file formats, and printability checks.
- [Projects and errors](projects-and-errors.md): local project storage and
  application diagnostics.

## Developing the project

- [Developer guide](developer-guide.md): setup, run commands, and source map.
- [Architecture](architecture.md): how the browser converter, web workspace,
  shared types, and worker fit together.
- [Image processing](image-processing.md): crops, thresholding, local AI, and
  contour generation.
- [Production rebuild plan](production-plan.md): proposed future architecture,
  clearly separated from the current implementation.
- [Proof-of-concept readiness](poc-readiness.md): dated implementation
  evidence and remaining integration work.

## Web workspace and mesh service

- [Next.js app overview](../apps/web/README.md)
- [Production deployment](../apps/web/docs/production-deployment.md): clean
  environment variables, S3/R2 CORS, health checks, and production logs.
- [Job lifecycle and API](../apps/web/docs/job-lifecycle.md): presets, session
  history, rate limiting, retries, and current integration limits.
- [Worker callback contract](../apps/web/docs/worker-contract.md): expected
  `/convert` request and authenticated result callback.
- [Database migrations](../apps/web/docs/migrations.md)
- [fal.ai smoke check](../apps/web/docs/fal-smoke-test.md): an explicit live
  provider request that may incur usage charges.
- [Mesh worker](../services/mesh-worker/README.md): Docker, endpoints, mesh
  repair, S3 artifact metadata, and the STL verification CLI.

## Current integration boundary

The browser converter works independently and exports locally. The Next.js
workspace submits cloud jobs and tracks their status. The checked-in FastAPI
worker accepts direct GLB uploads for inspection and export; it does not yet
implement the web app's `/convert` orchestration endpoint. A compatible worker
deployment is needed to complete that cloud flow. See the
[architecture guide](architecture.md).
