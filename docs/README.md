# Documentation

Start with the guide for the part of Image2Print you are working on. The Next.js job API now dispatches fal.ai results to the mesh-worker integration contract and accepts authenticated worker callbacks. The checked-in FastAPI worker still needs the `/convert` orchestration endpoint, and the root browser converter remains independent, so the repository is not yet one end-to-end production pipeline.

## Product and engineering

- [User guide](user-guide.md): use the existing browser-based converter.
- [Architecture](architecture.md): understand the repository parts and their boundaries.
- [Production rebuild plan](production-plan.md): proposed architecture and delivery sequence for a unified production product.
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
