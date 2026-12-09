import { NextResponse } from 'next/server'
import { logger } from '../../../../lib/logger'
import { checkBucketAccess } from '../../../../lib/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type CheckStatus = 'ok' | 'error'

async function checkDependency(name: string, run: () => Promise<void>) {
  try {
    await run()
    return { status: 'ok' as CheckStatus }
  } catch (error) {
    logger.error('health.dependency_failed', error, { dependency: name })
    return { status: 'error' as CheckStatus }
  }
}

async function checkMeshWorker() {
  const configuredUrl = process.env.MESH_WORKER_URL?.trim()
  if (!configuredUrl) throw new Error('MESH_WORKER_URL is not configured.')
  const base = new URL(configuredUrl)
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(base.hostname.toLowerCase())
  if (process.env.NODE_ENV === 'production' && (base.protocol !== 'https:' || isLocal)) {
    throw new Error('Production MESH_WORKER_URL must use HTTPS and a non-local host.')
  }

  const response = await fetch(new URL('/health', base), {
    cache: 'no-store',
    signal: AbortSignal.timeout(2500),
  })
  if (!response.ok) throw new Error(`Mesh worker health returned HTTP ${response.status}.`)
  const result: unknown = await response.json()
  if (!result || typeof result !== 'object' || (result as { status?: unknown }).status !== 'ok') {
    throw new Error('Mesh worker returned an unhealthy response.')
  }
}

export async function GET() {
  const startedAt = Date.now()
  const [database, storage, meshWorker] = await Promise.all([
    checkDependency('database', async () => (await import('../../../../lib/db')).checkDatabaseAccess(2500)),
    checkDependency('storage', () => checkBucketAccess(2500)),
    checkDependency('mesh_worker', checkMeshWorker),
  ])
  const healthy = database.status === 'ok' && storage.status === 'ok' && meshWorker.status === 'ok'
  const status = healthy ? 'ok' : 'error'

  logger.info('health.check', {
    status,
    database: database.status,
    storage: storage.status,
    meshWorker: meshWorker.status,
    durationMs: Date.now() - startedAt,
  })

  return NextResponse.json(
    {
      status,
      checks: { database, storage, meshWorker },
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
