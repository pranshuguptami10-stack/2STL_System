import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

function getSecret() {
  const secret = process.env.WEBHOOK_SECRET?.trim()
  if (!secret || secret.length < 32) throw new Error('WEBHOOK_SECRET must contain at least 32 characters.')
  return secret
}

function safeEqual(left: string, right: string) {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

export function createFalCallbackToken(jobId: string) {
  return createHmac('sha256', getSecret()).update(`fal:${jobId}`).digest('hex')
}

export function verifyFalCallbackToken(request: Request, jobId: string) {
  const token = new URL(request.url).searchParams.get('token')
  if (!token) return false
  return safeEqual(token, createFalCallbackToken(jobId))
}

export function verifyWorkerWebhookSecret(request: Request) {
  const authorization = request.headers.get('authorization') ?? ''
  const [scheme, suppliedSecret, extra] = authorization.split(' ')
  if (scheme?.toLowerCase() !== 'bearer' || !suppliedSecret || extra) return false
  return safeEqual(suppliedSecret, getSecret())
}

export function getWorkerWebhookSecret() {
  return getSecret()
}

export class RequestBodyTooLargeError extends Error {}

export async function readBoundedRequestBody(request: Request, maxBytes: number) {
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    byteLength += value.byteLength
    if (byteLength > maxBytes) {
      await reader.cancel()
      throw new RequestBodyTooLargeError(`Request body exceeds ${maxBytes} bytes.`)
    }
    chunks.push(value)
  }

  const body = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}
