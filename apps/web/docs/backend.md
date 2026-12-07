# Web backend guide

Short operational guides for the standalone Next.js application:

- [Job lifecycle and fal.ai](job-lifecycle.md): multipart upload, job APIs, webhook, configuration, and current limits.
- [Mesh worker contract](worker-contract.md): conversion request, authenticated callback schema, and worker responsibilities.
- [Database migrations](migrations.md): schema history, migration commands, and deployment policy.
- [fal.ai CLI smoke test](fal-smoke-test.md): explicit paid integration check.

The job system is not yet connected to the independent mesh worker or the root Vite converter. The broader rebuild proposal is in [the production plan](../../../docs/production-plan.md).
