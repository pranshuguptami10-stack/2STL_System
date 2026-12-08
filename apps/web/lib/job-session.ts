import type { NextResponse } from 'next/server'

const COOKIE_NAME = 'image2print_session'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function getBrowserSessionId(request: Request) {
  const cookieHeader = request.headers.get('cookie')
  if (!cookieHeader) return null
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`))
  const value = cookie?.slice(COOKIE_NAME.length + 1)
  return value && UUID_PATTERN.test(value) ? value : null
}

export function setBrowserSessionCookie(response: NextResponse, sessionId: string) {
  response.cookies.set(COOKIE_NAME, sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  })
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
