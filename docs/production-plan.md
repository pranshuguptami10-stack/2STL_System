# Production rebuild plan

This is a proposed target architecture for recreating Image2Print as one production product. It describes future work; it is not a description of features already connected in the repository. The Next.js app now has fal-to-worker dispatch and authenticated worker callbacks, but the checked-in FastAPI worker still needs the `/convert` orchestration endpoint. See [current architecture](architecture.md) for the current boundaries.

## Product boundary

Build one workflow that accepts an image, prepares or generates a 3D model, validates it, and delivers useful artifacts for either interactive/game use or 3D printing. The user should see one project and one job history across those stages. Preserve local preview and fast silhouette editing, while treating remote generation and mesh processing as explicit asynchronous work.

## Target repository shape

```text
apps/
  web/                 Authenticated project workspace and API
services/
  job-worker/           Durable orchestration and provider callbacks
  mesh-worker/          Blender/trimesh processing in a pinned image
packages/
  contracts/            Shared Zod schemas, API contracts, and status types
  geometry/             Reusable geometry rules and validation
  ui/                   Shared accessible UI components
infra/
  environments/         Repeatable dev, staging, and production config
docs/
```

Keep provider-specific code behind adapters. The web app should not own long-running compute, the mesh worker should not own user or project policy, and shared packages should contain stable contracts rather than application services.

## Production job flow

1. Authenticate the user and authorize access to the project.
2. Validate the image with size, MIME, and file-signature checks; reserve quota and create a job record.
3. Upload the original to private object storage using a short-lived signed request. Store an immutable object key and checksum.
4. Publish a durable job event through an outbox. A separate worker submits image-to-3D work to the selected provider.
5. Verify provider webhooks, deduplicate deliveries, and record provider request IDs and attempt history.
6. Download generated artifacts into private storage, validate their type and size, then dispatch mesh repair and format conversion as separate stages.
7. Persist validation results and artifact keys. Expose authorized, short-lived download URLs and update the project history.

Prefer an outbox-backed queue such as a managed cloud queue or a durable Redis queue over a request handler that tries to coordinate database and provider state in one network call. Database writes and queue publishing are separate failure domains; an outbox lets a relay retry safely.

## Data and state model

Use PostgreSQL as the source of truth for users, projects, jobs, attempts, and artifact metadata. Keep large binary data in object storage. Record a checksum, format, size, creation time, and producing job/version for each artifact. Keep source images immutable; represent edits and retries as new job inputs or explicit versions.

Model stage transitions explicitly, for example:

```text
queued → generating → generated → validating → processing → completed
   └─────────────── any retryable stage ────────────────→ retrying
   └──────────────── terminal error ───────────────────→ failed
```

Centralize allowed transitions and make every handler idempotent. Store attempt count, retry schedule, provider/model version, failure code, and a safe user-facing message. Keep transient provider outages distinct from invalid input and permanently unprintable geometry.

## Security and reliability

- Add authentication, project ownership checks, per-user quotas, request throttling, and idempotency keys before public launch.
- Keep buckets private; never accept arbitrary storage keys or unrestricted URLs from clients.
- Allowlist provider/model IDs and output hosts. Validate signed webhook timestamp, signature, request ID, and replay window.
- Enforce upload and generated-file limits while streaming. Scan or validate file signatures before parsing with Blender or trimesh.
- Use bounded concurrency, per-stage timeouts, retry policies with backoff, and dead-letter handling. Do not retry deterministic geometry errors indefinitely.
- Pin Blender, Python, and geometry dependencies in a worker image. Run conversion as a non-root process with CPU, memory, filesystem, and wall-clock limits.
- Define retention and deletion behavior for source images, provider copies, failed jobs, and generated artifacts.

## Working paradigms

- Use a typed API contract first: shared Zod input/output schemas, generated API documentation, and client/server validation from one source.
- Keep the web layer thin. It authenticates, records intent, and returns a job ID; workers perform long-running work.
- Treat generated files as versioned build artifacts with lineage, not mutable fields on a single job row.
- Use state-machine transitions and idempotency at every external boundary (queue, provider, webhook, storage).
- Maintain dev/staging/production parity with containers and environment templates. Migrations are reviewed, forward-only release steps.
- Add focused tests at boundaries: schema validation, state transitions, storage adapters, provider adapter contract, webhook signature/replay, and representative geometry fixtures.
- Track queue age, stage duration, failure rate, retries, worker memory, and artifact sizes. Carry a correlation ID from upload through provider and worker logs.

## Delivery sequence

1. Consolidate the user workflow and shared contracts; decide whether local silhouette extrusion remains a separate product mode or becomes a generation option.
2. Add authentication, project ownership, preset-aware schema, and durable job/outbox processing.
3. Implement provider adapters and secure webhook handling with staging credentials and real callback delivery.
4. Package the mesh worker with pinned Blender/trimesh, artifact limits, and queue-based dispatch.
5. Add format-specific outputs, download authorization, retention policies, operational dashboards, and deployment runbooks.
6. Gradually migrate the Vite UI to the shared workspace after feature parity and data migration plans are clear.

Do not make the existing browser converter call the new service until authentication, ownership, artifact retention, and error/retry behavior are defined end to end.
