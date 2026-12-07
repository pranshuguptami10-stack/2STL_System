import 'dotenv/config'

const MODEL_ID = process.env.FAL_MODEL_ID?.trim() || 'hitem3d/hi3d/v3.0/image-to-3d'
const DEFAULT_TEST_IMAGE = 'https://storage.googleapis.com/falserverless/example_inputs/dog.png'
const POLL_INTERVAL_MS = Number(process.env.FAL_POLL_INTERVAL_MS ?? 5000)
const TIMEOUT_MS = Number(process.env.FAL_TEST_TIMEOUT_MS ?? 20 * 60 * 1000)

type QueueSubmission = { request_id: string; status_url: string; response_url: string }
type QueueStatus = { status: string; queue_position?: number; error?: string }

function requireValue(value: string | undefined, name: string) {
  if (!value?.trim()) throw new Error(`${name} is required.`)
  return value.trim()
}

async function requestJson<T>(url: string, apiKey: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Key ${apiKey}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    signal: AbortSignal.timeout(30_000),
  })
  const body = await response.text()
  if (!response.ok) throw new Error(`fal.ai returned HTTP ${response.status}: ${body.slice(0, 1200)}`)
  try {
    return JSON.parse(body) as T
  } catch {
    throw new Error(`fal.ai returned a non-JSON response: ${body.slice(0, 500)}`)
  }
}

function findGlbUrl(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  for (const key of ['model_mesh', 'model_glb', 'glb']) {
    const file = record[key]
    if (file && typeof file === 'object' && typeof (file as Record<string, unknown>).url === 'string') {
      return (file as { url: string }).url
    }
  }
  for (const child of Object.values(record)) {
    const nested = findGlbUrl(child)
    if (nested) return nested
  }
  return undefined
}

async function main() {
  const apiKey = requireValue(process.env.FAL_KEY, 'FAL_KEY')
  const imageUrl = process.argv[2] || process.env.FAL_TEST_IMAGE_URL || DEFAULT_TEST_IMAGE
  if (!Number.isFinite(POLL_INTERVAL_MS) || POLL_INTERVAL_MS < 500) throw new Error('FAL_POLL_INTERVAL_MS must be at least 500.')
  if (!Number.isFinite(TIMEOUT_MS) || TIMEOUT_MS < POLL_INTERVAL_MS) throw new Error('FAL_TEST_TIMEOUT_MS must exceed the poll interval.')

  console.log(`Submitting ${imageUrl} to ${MODEL_ID}…`)
  const submitted = await requestJson<QueueSubmission>(`https://queue.fal.run/${MODEL_ID}`, apiKey, {
    method: 'POST',
    body: JSON.stringify({ image_url: imageUrl, export_format: 'glb' }),
  })
  if (!submitted.request_id || !submitted.status_url || !submitted.response_url) {
    throw new Error('fal.ai submit response is missing request_id, status_url, or response_url.')
  }
  console.log(`Queued request ${submitted.request_id}`)

  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    const status = await requestJson<QueueStatus>(submitted.status_url, apiKey)
    if (status.status === 'COMPLETED') {
      const result = await requestJson<unknown>(submitted.response_url, apiKey)
      const glbUrl = findGlbUrl(result)
      if (!glbUrl) throw new Error(`fal.ai completed but returned no model file URL: ${JSON.stringify(result).slice(0, 1200)}`)
      console.log(`GLB_URL=${glbUrl}`)
      return
    }
    if (status.status === 'FAILED' || status.status === 'ERROR') {
      throw new Error(`fal.ai request failed: ${status.error ?? status.status}`)
    }
    console.log(status.status === 'IN_QUEUE'
      ? `Still queued${status.queue_position === undefined ? '' : ` · position ${status.queue_position}`}`
      : `Status: ${status.status}`)
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
  throw new Error(`Timed out after ${Math.round(TIMEOUT_MS / 60_000)} minutes. Request ${submitted.request_id} may still be running.`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
