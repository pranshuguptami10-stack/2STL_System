# Web backend guide

Short operational guides for the standalone Next.js application:

- [Job lifecycle and fal.ai](job-lifecycle.md): multipart upload, job APIs, webhook, configuration, and current limits.
- [Mesh worker contract](worker-contract.md): conversion request, authenticated callback schema, and worker responsibilities.
- [Database migrations](migrations.md): schema history, migration commands, and deployment policy.
- [fal.ai CLI smoke test](fal-smoke-test.md): explicit paid integration check.

The web job API applies different fal.ai inference settings for game assets and 3D printing, and returns recent jobs scoped to an HttpOnly browser-session cookie. It dispatches fal.ai results to the mesh-worker `/convert` contract and accepts authenticated completion callbacks. The checked-in FastAPI service offers direct `/inspect` and export routes but does not yet implement `/convert`, so a compatible worker deployment is still needed to complete the cloud job flow. The root Vite converter remains independent. The broader rebuild proposal is in [the production plan](../../../docs/production-plan.md).
