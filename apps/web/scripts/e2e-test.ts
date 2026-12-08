import 'dotenv/config'

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import postgres from 'postgres'

const PRESETS = ['game_asset', '3d_print', 'game_asset', '3d_print', 'game_asset'] as const
const EXPECTED_STATES = ['queued', 'generating', 'converting', 'ready']
const REQUIRED_ARTIFACTS = ['glbUrl', 'fbxUrl', 'objUrl', 'stlUrl'] as const
const DEFAULT_BASE_URL = 'http://localhost:3000'
const DEFAULT_POLL_INTERVAL_MS = 100
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000

type Preset = (typeof PRESETS)[number]
type JobRow = { id: string; status: string; preset: Preset; error_message: string | null }
type JobResponse = {
  id: string
  status: string
  preset: Preset
  assets?: Record<string, unknown>
  errorMessage?: string | null
}

function requiredEnv(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

function readPositiveInteger(name: string, fallback: number) {
  const raw = process.env[name]
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`)
  return value
}

function imageType(filePath: string) {
  switch (extname(filePath).toLowerCase()) {
    case '.png': return 'image/png'
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    default: throw new Error('E2E_IMAGE_PATH must point to a PNG, JPG, or WebP image.')
  }
}

function validateBaseUrl(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('E2E_BASE_URL must use HTTP or HTTPS.')
  return url.origin
}

async function submitJob(input: {
  baseUrl: string
  sessionId: string
  imageBytes: Uint8Array
  imageName: string
  contentType: string
  preset: Preset
}) {
  const form = new FormData()
  form.set('image', new Blob([input.imageBytes], { type: input.contentType }), input.imageName)
  form.set('preset', input.preset)

  const response = await fetch(`${input.baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { Cookie: `image2print_session=${input.sessionId}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  })
  const body = await response.json().catch(() => ({})) as { jobId?: string; error?: string }
  if (response.status !== 202 || !body.jobId) {
    throw new Error(`POST /api/jobs (${input.preset}) returned HTTP ${response.status}: ${body.error ?? 'missing jobId'}`)
  }
  console.log(`Submitted ${input.preset} job ${body.jobId} (HTTP 202).`)
  return { id: body.jobId, preset: input.preset }
}

async function watchStateTransitions(input: {
  database: ReturnType<typeof postgres>
  sessionId: string
  startedAt: Date
  isSubmissionComplete: () => boolean
  timeoutMs: number
  pollIntervalMs: number
}) {
  const stateByJob = new Map<string, string[]>()
  const deadline = Date.now() + input.timeoutMs

  while (Date.now() < deadline) {
    const rows = await input.database<JobRow[]>`
      select id::text as id, status::text as status, preset::text as preset, error_message
      from job_records
      where browser_session_id = ${input.sessionId} and created_at >= ${input.startedAt}
      order by created_at asc
    `

    if (rows.length > PRESETS.length) throw new Error(`Expected five test jobs, found ${rows.length}.`)
    for (const row of rows) {
      const status = row.status.toLowerCase()
      const states = stateByJob.get(row.id) ?? []
      const lastState = states.at(-1)
      if (status === 'failed') {
        throw new Error(`Job ${row.id} failed during ${lastState ?? 'submission'}: ${row.error_message ?? 'no error message'}`)
      }
      if (status !== lastState) {
        const expectedNext = EXPECTED_STATES[states.length]
        if (status !== expectedNext) {
          throw new Error(`Job ${row.id} skipped or reordered a state: expected ${expectedNext ?? 'no further state'}, observed ${status}. Observed: ${states.join(' → ') || '(none)'}.`)
        }
        states.push(status)
        stateByJob.set(row.id, states)
        console.log(`${row.id}: ${states.map((state) => state.toUpperCase()).join(' → ')}`)
      }
    }

    const allReady = rows.length === PRESETS.length
      && rows.every((row) => stateByJob.get(row.id)?.at(-1) === 'ready')
    if (allReady) return
    if (input.isSubmissionComplete() && rows.length !== PRESETS.length) {
      throw new Error(`Expected five jobs in the test session, found ${rows.length}.`)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, input.pollIntervalMs))
  }

  const summary = [...stateByJob.entries()].map(([id, states]) => `${id}: ${states.join(' → ')}`).join('\n')
  throw new Error(`Timed out waiting for all jobs to reach READY after ${Math.round(input.timeoutMs / 60_000)} minutes.\n${summary}`)
}

async function getResponseSize(url: string, jobId: string, assetName: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`${jobId} ${assetName} URL returned HTTP ${response.status}; expected HTTP 200.`)
  }

  const contentLength = response.headers.get('content-length')
  if (contentLength !== null) {
    const size = Number(contentLength)
    await response.body?.cancel()
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new Error(`${jobId} ${assetName} has an invalid or zero Content-Length (${contentLength}).`)
    }
    return size
  }

  // Some S3-compatible gateways omit Content-Length. Count the streamed body
  // in that case; normal S3 responses use the header so large files are not
  // downloaded in full during the check.
  if (!response.body) throw new Error(`${jobId} ${assetName} returned no response body.`)
  const reader = response.body.getReader()
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  if (size <= 0) throw new Error(`${jobId} ${assetName} returned an empty body.`)
  return size
}

async function verifyJobAndArtifacts(baseUrl: string, job: { id: string; preset: Preset }) {
  const response = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.id)}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  if (response.status !== 200) throw new Error(`GET /api/jobs/${job.id} returned HTTP ${response.status}; expected HTTP 200.`)
  const result = await response.json() as JobResponse
  if (result.id !== job.id || result.status.toLowerCase() !== 'ready' || result.preset !== job.preset) {
    throw new Error(`GET /api/jobs/${job.id} returned an unexpected job result: ${JSON.stringify(result)}`)
  }

  const artifacts = REQUIRED_ARTIFACTS.map((key) => {
    const value = result.assets?.[key]
    if (typeof value !== 'string') throw new Error(`Job ${job.id} is READY but is missing assets.${key}.`)
    return { key, url: value }
  })
  const sizes = await Promise.all(artifacts.map(async ({ key, url }) => ({
    key,
    size: await getResponseSize(url, job.id, key),
  })))

  for (const { key, size } of sizes) console.log(`${job.id} ${key}: HTTP 200, ${size.toLocaleString()} bytes`)
}

async function main() {
  if (process.env.E2E_ALLOW_PAID_GENERATIONS !== '1') {
    throw new Error('This test submits five fal.ai jobs. Set E2E_ALLOW_PAID_GENERATIONS=1 to confirm and continue.')
  }

  const baseUrl = validateBaseUrl(process.env.E2E_BASE_URL?.trim() || DEFAULT_BASE_URL)
  const databaseUrl = requiredEnv('DATABASE_URL')
  const imagePath = resolve(requiredEnv('E2E_IMAGE_PATH'))
  const contentType = imageType(imagePath)
  const imageBytes = new Uint8Array(await readFile(imagePath))
  if (!imageBytes.byteLength) throw new Error('E2E_IMAGE_PATH points to an empty file.')
  if (imageBytes.byteLength > 10 * 1024 * 1024) throw new Error('E2E_IMAGE_PATH must be 10 MiB or smaller.')

  const timeoutMs = readPositiveInteger('E2E_TIMEOUT_MS', DEFAULT_TIMEOUT_MS)
  const pollIntervalMs = readPositiveInteger('E2E_POLL_INTERVAL_MS', DEFAULT_POLL_INTERVAL_MS)
  const sessionId = randomUUID()
  const startedAt = new Date(Date.now() - 5_000)
  const database = postgres(databaseUrl, { max: 1, connect_timeout: 10, idle_timeout: 5 })
  let submissionsComplete = false

  console.log(`Target: ${baseUrl}`)
  console.log(`Image: ${basename(imagePath)} (${contentType}, ${imageBytes.byteLength.toLocaleString()} bytes)`)
  console.log('Starting five concurrent submissions: 3 game_asset and 2 3d_print.')

  const watcher = watchStateTransitions({
    database,
    sessionId,
    startedAt,
    isSubmissionComplete: () => submissionsComplete,
    timeoutMs,
    pollIntervalMs,
  }).catch((error: unknown) => error)

  let jobs: { id: string; preset: Preset }[] = []
  let runError: unknown
  let didFail = false
  try {
    const submissions = await Promise.allSettled(PRESETS.map((preset) => submitJob({
      baseUrl,
      sessionId,
      imageBytes,
      imageName: basename(imagePath),
      contentType,
      preset,
    })))
    submissionsComplete = true
    const failedSubmission = submissions.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failedSubmission) throw failedSubmission.reason
    jobs = submissions.map((result) => (result as PromiseFulfilledResult<{ id: string; preset: Preset }>).value)

    const transitionError = await watcher
    if (transitionError instanceof Error) throw transitionError
    const observedPresets = jobs.map((job) => job.preset).sort()
    const expectedPresets = [...PRESETS].sort()
    if (observedPresets.join(',') !== expectedPresets.join(',')) {
      throw new Error('Submitted job presets did not match the requested distribution.')
    }
    console.log('All five jobs followed QUEUED → GENERATING → CONVERTING → READY.')
    await Promise.all(jobs.map((job) => verifyJobAndArtifacts(baseUrl, job)))
    console.log('End-to-end check passed: all job status and artifact checks succeeded.')
  } catch (error) {
    didFail = true
    runError = error
  } finally {
    submissionsComplete = true
    await watcher
    await database.end({ timeout: 5 })
  }
  if (didFail) throw runError
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
