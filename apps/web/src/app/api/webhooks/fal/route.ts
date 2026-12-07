import { createHash, createPublicKey, verify } from 'node:crypto'
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { jobRecords } from '../../../../db/schema'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_RESULT_BYTES = 250 * 1024 * 1024
const MAX_CLOCK_SKEW_SECONDS = 5 * 60
type FalPublicKey = { kty: 'OKP'; crv: 'Ed25519'; x: string }
let cachedKeys: FalPublicKey[] = []
let keysExpiresAt = 0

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
      // Ignore unsupported or malformed keys while trying the remaining published keys.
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

async function readLimitedBody(response: Response) {
  const declaredLength = Number(response.headers.get('content-length') || 0)
  if (declaredLength > MAX_RESULT_BYTES) throw new Error('Generated GLB exceeds the 250 MB storage limit.')
  if (!response.body) throw new Error('Generated GLB response has no content.')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_RESULT_BYTES) {
      await reader.cancel()
      throw new Error('Generated GLB exceeds the 250 MB storage limit.')
    }
    parts.push(value)
  }
  const output = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.byteLength
  }
  return output
}

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length') || 0) > 2 * 1024 * 1024) {
    return NextResponse.json({ error: 'Webhook payload is too large.' }, { status: 413 })
  }
  const rawBody = new Uint8Array(await request.arrayBuffer())
  if (rawBody.byteLength > 2 * 1024 * 1024) return NextResponse.json({ error: 'Webhook payload is too large.' }, { status: 413 })
  let validSignature: boolean
  try {
    validSignature = await isValidFalSignature(request, rawBody)
  } catch (error) {
    console.error('Could not verify fal webhook signature', error)
    return NextResponse.json({ error: 'Webhook signature verification is temporarily unavailable.' }, { status: 503 })
  }
  if (!validSignature) return NextResponse.json({ error: 'Invalid fal webhook signature.' }, { status: 401 })

  let payload: { request_id?: unknown; status?: unknown; payload?: unknown; error?: unknown }
  try {
    const decoded: unknown = JSON.parse(new TextDecoder().decode(rawBody))
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new Error('Webhook body must be an object.')
    payload = decoded
  } catch {
    return NextResponse.json({ error: 'Webhook body must be valid JSON.' }, { status: 400 })
  }
  const headerRequestId = request.headers.get('x-fal-webhook-request-id')
  if (typeof payload.request_id !== 'string' || payload.request_id !== headerRequestId || !['OK', 'ERROR'].includes(String(payload.status))) {
    return NextResponse.json({ error: 'Webhook request ID or status is invalid.' }, { status: 400 })
  }

  try {
    const { db } = await import('../../../../../lib/db')
    const [job] = await db.select().from(jobRecords).where(eq(jobRecords.falRequestId, payload.request_id)).limit(1)
    if (!job) return NextResponse.json({ error: 'No job matches this fal request.' }, { status: 404 })
    if (job.status !== 'generating') return NextResponse.json({ received: true, duplicate: true })
    const [claimed] = await db.update(jobRecords)
      .set({ status: 'processing' })
      .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'generating')))
      .returning({ id: jobRecords.id })
    if (!claimed) return NextResponse.json({ received: true, duplicate: true })

    if (payload.status === 'ERROR') {
      const reason = typeof payload.error === 'string' ? payload.error : 'fal.ai generation failed.'
      await db.update(jobRecords).set({ status: 'failed', errorMessage: reason.slice(0, 1000) }).where(eq(jobRecords.id, job.id))
      return NextResponse.json({ received: true })
    }

    const modelUrl = findGlbUrl(payload.payload)
    if (!modelUrl) throw new Error('fal webhook completed without a GLB model URL.')
    const parsedModelUrl = new URL(modelUrl)
    if (parsedModelUrl.protocol !== 'https:') throw new Error('fal returned an invalid model URL.')
    const modelResponse = await fetch(parsedModelUrl, { signal: AbortSignal.timeout(45_000) })
    if (!modelResponse.ok) throw new Error(`Could not download fal model (HTTP ${modelResponse.status}).`)
    const modelBytes = await readLimitedBody(modelResponse)
    if (modelBytes.byteLength < 12 || String.fromCharCode(...modelBytes.slice(0, 4)) !== 'glTF') {
      throw new Error('fal result is not a valid binary GLB model.')
    }
    const outputModelKey = `jobs/${job.id}/output/model.glb`
    const { putPrivateObject } = await import('../../../../../lib/storage')
    await putPrivateObject({ objectKey: outputModelKey, contentType: 'model/gltf-binary', body: modelBytes })
    await db.update(jobRecords).set({ status: 'completed', outputModelKey, completedAt: new Date() }).where(eq(jobRecords.id, job.id))
    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('Failed to process fal webhook', error)
    const message = error instanceof Error ? error.message : 'Failed to process generated model.'
    try {
      const { db } = await import('../../../../../lib/db')
      await db.update(jobRecords)
        .set({ status: 'failed', errorMessage: message.slice(0, 1000) })
        .where(eq(jobRecords.falRequestId, String(payload.request_id)))
    } catch (updateError) {
      console.error('Failed to mark job as failed after fal webhook error', updateError)
    }
    return NextResponse.json({ error: 'Could not process generated model.' }, { status: 500 })
  }
}
