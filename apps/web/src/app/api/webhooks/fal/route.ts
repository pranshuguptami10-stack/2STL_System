import { createHash, createPublicKey, verify } from 'node:crypto'
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobRecords } from '../../../../db/schema'
import { getWorkerWebhookSecret, readBoundedRequestBody, RequestBodyTooLargeError, verifyFalCallbackToken } from '../../../../../lib/webhook-auth'
import { logger } from '../../../../../lib/logger'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_WEBHOOK_BYTES = 2 * 1024 * 1024
const MAX_CLOCK_SKEW_SECONDS = 5 * 60
type FalPublicKey = { kty: 'OKP'; crv: 'Ed25519'; x: string }
let cachedKeys: FalPublicKey[] = []
let keysExpiresAt = 0

const falPayloadSchema = z.object({
  request_id: z.string().min(1),
  status: z.enum(['OK', 'ERROR']),
  payload: z.unknown().optional(),
  error: z.string().optional(),
})

async function getFalPublicKeys() {
  if (cachedKeys.length && keysExpiresAt > Date.now()) return cachedKeys
  const response = await fetch('https://rest.fal.ai/.well-known/jwks.json', { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`fal JWKS request failed with ${response.status}.`)
  const result: unknown = await response.json()
  if (!result || typeof result !== 'object' || !Array.isArray((result as { keys?: unknown }).keys)) {
    throw new Error('fal JWKS response is invalid.')
  }
  cachedKeys = (result as { keys: unknown[] }).keys.filter((key): key is FalPublicKey => {
    if (!key || typeof key !== 'object') return false
    const item = key as Record<string, unknown>
    return item.kty === 'OKP' && item.crv === 'Ed25519' && typeof item.x === 'string'
  })
  keysExpiresAt = Date.now() + 24 * 60 * 60 * 1000
  if (!cachedKeys.length) throw new Error('fal JWKS contains no supported signing keys.')
  return cachedKeys
}

async function isValidFalSignature(request: Request, rawBody: Uint8Array) {
  const requestId = request.headers.get('x-fal-webhook-request-id')
  const userId = request.headers.get('x-fal-webhook-user-id')
  const timestamp = request.headers.get('x-fal-webhook-timestamp')
  const signatureHex = request.headers.get('x-fal-webhook-signature')
  if (!requestId || !userId || !timestamp || !signatureHex || !/^\d+$/.test(timestamp) || !/^[a-f0-9]+$/i.test(signatureHex)) return false
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return false
  const bodyHash = createHash('sha256').update(rawBody).digest('hex')
  const signedMessage = Buffer.from([requestId, userId, timestamp, bodyHash].join('\n'), 'utf8')
  const signature = Buffer.from(signatureHex, 'hex')
  for (const jwk of await getFalPublicKeys()) {
    try {
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' })
      if (verify(null, signedMessage, publicKey, signature)) return true
    } catch {
      // Ignore malformed or unsupported keys while trying the remaining keys.
    }
  }
  return false
}

function findGlbUrl(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  for (const key of ['model_mesh', 'model_glb', 'glb']) {
    const candidate = record[key]
    if (candidate && typeof candidate === 'object' && typeof (candidate as Record<string, unknown>).url === 'string') {
      return (candidate as { url: string }).url
    }
  }
  for (const child of Object.values(record)) {
    const nestedUrl = findGlbUrl(child)
    if (nestedUrl) return nestedUrl
  }
  return undefined
}

function getWorkerConfiguration() {
  const workerUrl = process.env.MESH_WORKER_URL?.trim()
  const appUrl = process.env.APP_URL?.trim()
  if (!workerUrl || !appUrl) throw new Error('MESH_WORKER_URL and APP_URL are required for conversion dispatch.')
  const workerEndpoint = new URL(`${workerUrl.replace(/\/+$/, '')}/convert`)
  const callbackUrl = new URL('/api/webhooks/worker', appUrl)
  return { workerEndpoint, callbackUrl }
}

const MAX_WORKER_DISPATCH_RETRIES = 2
const WORKER_DISPATCH_TIMEOUT_MS = 15_000

function isTimeoutError(error: unknown) {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: unknown; cause?: { code?: unknown } }).code
    ?? (error as { cause?: { code?: unknown } }).cause?.code
  return typeof code === 'string' && [
    'ETIMEDOUT',
    'ESOCKETTIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_BODY_TIMEOUT',
  ].includes(code)
}

async function dispatchWorkerWithRetries(
  workerEndpoint: URL,
  workerSecret: string,
  body: string,
) {
  for (let attempt = 0; attempt <= MAX_WORKER_DISPATCH_RETRIES; attempt++) {
    try {
      const response = await fetch(workerEndpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${workerSecret}`,
          'content-type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(WORKER_DISPATCH_TIMEOUT_MS),
      })
      if ((response.status === 408 || response.status === 504) && attempt < MAX_WORKER_DISPATCH_RETRIES) {
        await response.body?.cancel().catch(() => undefined)
        logger.warn('webhook.worker_dispatch_retry', { attempt: attempt + 1 })
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
        continue
      }
      return response
    } catch (error) {
      if (!isTimeoutError(error) || attempt >= MAX_WORKER_DISPATCH_RETRIES) throw error
      logger.warn('webhook.worker_dispatch_retry', { attempt: attempt + 1 })
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
    }
  }
  throw new Error('Mesh worker dispatch timed out after the retry limit.')
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const jobId = url.searchParams.get('jobId')
  if (!jobId || !url.searchParams.has('token')) return NextResponse.json({ error: 'Webhook token is missing.' }, { status: 401 })

  let tokenIsValid: boolean
  try {
    tokenIsValid = verifyFalCallbackToken(request, jobId)
  } catch (error) {
    logger.error('webhook.fal_secret_unavailable', error)
    return NextResponse.json({ error: 'Webhook authentication is not configured.' }, { status: 503 })
  }
  if (!tokenIsValid) return NextResponse.json({ error: 'Invalid webhook token.' }, { status: 401 })

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MAX_WEBHOOK_BYTES) return NextResponse.json({ error: 'Webhook payload is too large.' }, { status: 413 })
  let rawBody: Uint8Array
  try {
    rawBody = await readBoundedRequestBody(request, MAX_WEBHOOK_BYTES)
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: 'Webhook payload is too large.' }, { status: 413 })
    return NextResponse.json({ error: 'Could not read webhook payload.' }, { status: 400 })
  }

  let signatureIsValid: boolean
  try {
    signatureIsValid = await isValidFalSignature(request, rawBody)
  } catch (error) {
    logger.error('webhook.fal_signature_verification_unavailable', error)
    return NextResponse.json({ error: 'Webhook signature verification is temporarily unavailable.' }, { status: 503 })
  }
  if (!signatureIsValid) return NextResponse.json({ error: 'Invalid fal webhook signature.' }, { status: 401 })

  let rawPayload: unknown
  try {
    rawPayload = JSON.parse(new TextDecoder().decode(rawBody))
  } catch {
    return NextResponse.json({ error: 'Webhook body must be valid JSON.' }, { status: 400 })
  }
  const parsedPayload = falPayloadSchema.safeParse(rawPayload)
  if (!parsedPayload.success) return NextResponse.json({ error: 'Webhook body is invalid.' }, { status: 400 })
  const payload = parsedPayload.data
  if (payload.request_id !== request.headers.get('x-fal-webhook-request-id')) {
    return NextResponse.json({ error: 'Webhook request ID does not match its signature headers.' }, { status: 400 })
  }

  try {
    const { db } = await import('../../../../../lib/db')
    const [job] = await db.select().from(jobRecords).where(eq(jobRecords.falRequestId, payload.request_id)).limit(1)
    if (!job || job.id !== jobId) return NextResponse.json({ error: 'No job matches this fal request.' }, { status: 404 })

    if (payload.status === 'ERROR') {
      if (job.status === 'generating') {
        await db.update(jobRecords)
          .set({ status: 'failed', errorMessage: (payload.error || 'fal.ai generation failed.').slice(0, 1000) })
          .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'generating')))
      }
      return NextResponse.json({ received: true })
    }

    const glbUrl = findGlbUrl(payload.payload)
    let validGlbUrl = false
    try {
      validGlbUrl = Boolean(glbUrl) && new URL(glbUrl!).protocol === 'https:'
    } catch {
      validGlbUrl = false
    }
    if (!validGlbUrl || !glbUrl) {
      if (job.status === 'generating') {
        await db.update(jobRecords)
          .set({ status: 'failed', errorMessage: 'fal result did not include a valid HTTPS GLB URL.' })
          .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'generating')))
      }
      return NextResponse.json({ error: 'fal result must include an HTTPS GLB URL.' }, { status: 422 })
    }

    if (job.status !== 'converting') {
      if (job.status !== 'generating') return NextResponse.json({ received: true, duplicate: true })
      const [claimed] = await db.update(jobRecords)
        .set({ status: 'converting', errorMessage: null })
        .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'generating')))
        .returning({ id: jobRecords.id })
      if (!claimed) return NextResponse.json({ received: true, duplicate: true })
    }

    const { workerEndpoint, callbackUrl } = getWorkerConfiguration()
    const workerSecret = getWorkerWebhookSecret()
    const dispatchBody = JSON.stringify({ jobId: job.id, glbUrl, preset: job.preset, callbackUrl: callbackUrl.toString() })
    const response = await dispatchWorkerWithRetries(workerEndpoint, workerSecret, dispatchBody)
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500)
      await db.update(jobRecords)
        .set({ errorMessage: `Mesh worker dispatch failed (${response.status}): ${detail}`.slice(0, 1000) })
        .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'converting')))
      return NextResponse.json({ error: 'Mesh worker did not accept the conversion request.' }, { status: 503 })
    }
    await db.update(jobRecords).set({ errorMessage: null }).where(eq(jobRecords.id, job.id))
    return NextResponse.json({ received: true, status: 'converting' })
  } catch (error) {
    logger.error('webhook.worker_dispatch_failed', error, { jobId })
    return NextResponse.json({ error: 'Could not dispatch mesh conversion.' }, { status: 503 })
  }
}
