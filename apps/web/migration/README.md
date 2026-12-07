# Migration output

Drizzle Kit writes generated PostgreSQL migrations and schema snapshots into this directory. The initial checked-in migration creates `job_records` from `src/db/schema.ts`; see [`../docs/migrations.md`](../docs/migrations.md) for its columns, invariants, and deployment process.
