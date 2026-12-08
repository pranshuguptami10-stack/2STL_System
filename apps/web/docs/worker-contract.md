# Mesh worker callback contract

This is the handoff contract between the Next.js app and the independently maintained mesh worker. Implement the worker side at `${MESH_WORKER_URL}/convert` and send the final callback to the `callbackUrl` provided in the request. The checked-in FastAPI worker does not yet implement `/convert`; its `/inspect` endpoint is a separate direct-upload API and does not submit callbacks.

## App-to-worker request

The app sends an HTTP `POST` with `Content-Type: application/json` and `Authorization: Bearer <WEBHOOK_SECRET>`:

```json
{
  "jobId": "00000000-0000-4000-8000-000000000000",
  "glbUrl": "https://fal.media/files/generated-model.glb",
  "preset": "3d_print",
  "callbackUrl": "https://app.example.com/api/webhooks/worker"
}
```

The worker should respond with `202 Accepted` after durably accepting the work, then convert in the background. The fal result URL is temporary; fetch it promptly. Deduplicate submissions by `jobId`: the fal webhook retries a timed-out dispatch up to two additional times, and fal itself may retry callback delivery if acknowledgement is lost.

## Worker-to-app callback

Send an HTTP `POST` to `callbackUrl`, with `Authorization: Bearer <WEBHOOK_SECRET>` and `Content-Type: application/json`:

```json
{
  "jobId": "00000000-0000-4000-8000-000000000000",
  "status": "READY",
  "assets": {
    "glbUrl": "https://assets.example.com/model.glb",
    "objUrl": "https://assets.example.com/model.obj",
    "stlUrl": "https://assets.example.com/model.stl",
    "fbxUrl": "https://assets.example.com/model.fbx"
  },
  "metadata": {
    "manifold": true,
    "triangleCount": 24000,
    "units": "mm",
    "dimensionsMm": { "x": 100.0, "y": 75.0, "z": 50.0 },
    "watertight": true,
    "printabilityWarnings": [],
    "assetSizesBytes": { "glb": 1835000, "fbx": 2100000 }
  }
}
```

`assets.glbUrl` is required for `READY`; other `*Url` entries are optional and must be valid URLs. In production, artifact URLs must use HTTPS and be readable by the browser for preview/download. Metadata must be JSON and at most 64 KiB.

When the worker stores output files in S3, set download metadata on each
object: `Content-Disposition: attachment; filename="model.{ext}"`. Use
`model/gltf-binary` for GLB, `model/stl` for STL, and
`application/octet-stream` for OBJ and FBX. The helper in
`services/mesh-worker/storage.py` applies these values and returns `s3://`
URIs; the worker must still provide HTTPS URLs in this callback, for example
by creating presigned downloads. The checked-in worker exposes the helper but
does not yet upload artifacts or implement `/convert`.

The worker should include the final measured `dimensionsMm`, `watertight` result, and any `printabilityWarnings` in metadata when available. Warnings may include remaining boundary/non-manifold edges or sampled thin walls; they do not replace the app's job status. Optional `assetSizesBytes` values let the export drawer show exact file sizes when browser access to artifact `Content-Length` is unavailable.

For failure, send `{"jobId":"…","status":"FAILED","errorMessage":"…","metadata":{…}}`. The app records the error and marks the job failed. Return a 2xx response after the callback is accepted; repeated callbacks for an already completed job are acknowledged idempotently.

## Secret and deployment setup

Set the same high-entropy `WEBHOOK_SECRET` in the Next.js app and the worker. Treat it as a shared bearer credential. Do not put it in callback URLs, job records, or logs. Set `MESH_WORKER_URL` in the app and make `APP_URL` publicly reachable over HTTPS from the worker. For local development, use a tunnel or another public callback URL if the worker runs outside the local machine.

The app currently sends the secret as an authorization header to `/convert`; the worker should use the same secret when calling back. If deployment requires rotating the secret, coordinate the app and worker rollout so both accept the new value before the old one is removed.
