# Documentation

Start with the guide for the part of Image2Print you are working on. The original browser converter now has mesh inspection controls in its Three.js viewer. The separate Next.js app submits preset-specific fal.ai jobs and tracks recent jobs by browser session. The FastAPI worker provides direct GLB inspection and export routes, but still needs the `/convert` orchestration endpoint to complete the cloud job pipeline.

## Product and engineering

- [User guide](user-guide.md): use the existing browser-based converter.
- [Architecture](architecture.md): understand the repository parts and their boundaries.
- [Production rebuild plan](production-plan.md): proposed architecture and delivery sequence for a unified production product.
- [Proof-of-concept readiness](poc-readiness.md): implementation evidence, local build/test metrics, integration gaps, and flowchart.
- [Developer guide](developer-guide.md): setup, commands, and links to engineering topics.
- [Image processing](image-processing.md): crops, masks, local segmentation, and contours.
- [Geometry and exports](geometry.md): mesh generation, validation, dimensions, and formats.
- [Projects and errors](projects-and-errors.md): browser persistence and diagnostics.

## Services

- [Web app overview](../apps/web/README.md)
- [Job lifecycle and fal.ai](../apps/web/docs/job-lifecycle.md)
- [Database migrations](../apps/web/docs/migrations.md)
- [fal.ai CLI smoke test](../apps/web/docs/fal-smoke-test.md)
- [Mesh worker](../services/mesh-worker/README.md)
