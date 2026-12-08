import { NextRequest, NextResponse } from 'next/server'

const WINDOW_MS = 60 * 60 * 1000
const MAX_GENERATIONS_PER_WINDOW = 5
const MAX_BUCKETS = 50_000
const COOKIE_NAME = 'image2print_session'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type WindowBucket = { timestamps: number[] }
const windows = new Map<string, WindowBucket>()
let lastCleanup = 0

function getClientIp(request: NextRequest) {
  // The deployment proxy must strip client-supplied forwarding headers and set its own.
  const trustedIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip')
  if (trustedIp?.trim()) return trustedIp.trim()
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || 'unknown'
}

function pruneWindows(now: number) {
  if (now - lastCleanup < 60_000) return
  lastCleanup = now
  for (const [key, bucket] of windows) {
    bucket.timestamps = bucket.timestamps.filter((timestamp) => now - timestamp < WINDOW_MS)
    if (!bucket.timestamps.length) windows.delete(key)
  }
}

function consumeGenerationSlot(key: string, now: number) {
  pruneWindows(now)
  const existing = windows.get(key)
  if (!existing && windows.size >= MAX_BUCKETS) {
    return { allowed: false as const, retryAfter: 60, capacity: true as const }
  }
  const bucket = existing ?? { timestamps: [] }
  bucket.timestamps = bucket.timestamps.filter((timestamp) => now - timestamp < WINDOW_MS)
  if (bucket.timestamps.length >= MAX_GENERATIONS_PER_WINDOW) {
    windows.set(key, bucket)
    return { allowed: false as const, retryAfter: Math.max(1, Math.ceil((bucket.timestamps[0] + WINDOW_MS - now) / 1000)), capacity: false as const }
  }
  bucket.timestamps.push(now)
  windows.set(key, bucket)
  return { allowed: true as const, remaining: MAX_GENERATIONS_PER_WINDOW - bucket.timestamps.length }
}

function isGenerationRequest(request: NextRequest) {
  if (request.method !== 'POST') return false
  const path = request.nextUrl.pathname.replace(/\/+$/, '')
  return path === '/api/jobs' || /^\/api\/jobs\/[0-9a-f-]+\/retry$/i.test(path)
}

export function middleware(request: NextRequest) {
  if (!isGenerationRequest(request)) return NextResponse.next()

  const rawSessionId = request.cookies.get(COOKIE_NAME)?.value
  const sessionId = rawSessionId && UUID_PATTERN.test(rawSessionId) ? rawSessionId : 'no-session'
  const ip = getClientIp(request)
  const key = `${ip}:${sessionId}`
  const result = consumeGenerationSlot(key, Date.now())

  if (!result.allowed) {
    return NextResponse.json(
      { error: result.capacity ? 'Generation protection is temporarily at capacity. Please try again shortly.' : 'You’ve reached the limit of 5 generations per hour. Please try again after the cooldown.' },
      {
        status: result.capacity ? 503 : 429,
        headers: {
          'Retry-After': String(result.retryAfter),
          'X-RateLimit-Limit': String(MAX_GENERATIONS_PER_WINDOW),
          'X-RateLimit-Remaining': '0',
          'Cache-Control': 'private, no-store',
        },
      },
    )
  }

  const response = NextResponse.next()
  response.headers.set('X-RateLimit-Limit', String(MAX_GENERATIONS_PER_WINDOW))
  response.headers.set('X-RateLimit-Remaining', String(result.remaining))
  return response
}

export const config = {
  matcher: ['/api/jobs/:path*'],
}
