import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobRecords } from '../../../../db/schema'
import { readBoundedRequestBody, RequestBodyTooLargeError, verifyWorkerWebhookSecret } from '../../../../../lib/webhook-auth'
import { logger } from '../../../../../lib/logger'

export const runtime = 'nodejs'

const assetUrlsSchema = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*Url$/),
  z.url(),
)
const metadataSchema = z.record(z.string(), z.unknown())
const workerResultSchema = z.object({
  jobId: z.string().uuid(),
  status: z.enum(['READY', 'FAILED', 'ready', 'failed']).default('READY'),
  assets: assetUrlsSchema.optional(),
  glbUrl: z.url().optional(),
  objUrl: z.url().optional(),
  stlUrl: z.url().optional(),
  fbxUrl: z.url().optional(),
  metadata: metadataSchema.optional(),
  errorMessage: z.string().max(1000).optional(),
}).refine((result) => result.status.toLowerCase() === 'failed' || Boolean(result.assets?.glbUrl || result.glbUrl), {
  message: 'A final GLB URL is required.',
  path: ['assets', 'glbUrl'],
})

function validAssetProtocol(url: string) {
  const protocol = new URL(url).protocol
  return protocol === 'https:' || (process.env.NODE_ENV !== 'production' && protocol === 'http:')
}

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length') || 0) > 128 * 1024) {
    return NextResponse.json({ error: 'Worker callback payload is too large.' }, { status: 413 })
  }

  let authenticated: boolean
  try {
    authenticated = verifyWorkerWebhookSecret(request)
  } catch (error) {
    logger.error('webhook.worker_secret_unavailable', error)
    return NextResponse.json({ error: 'Webhook authentication is not configured.' }, { status: 503 })
  }
  if (!authenticated) return NextResponse.json({ error: 'Invalid worker webhook authorization.' }, { status: 401 })

  let body: unknown
  try {
    const rawBody = await readBoundedRequestBody(request, 128 * 1024)
    body = JSON.parse(new TextDecoder().decode(rawBody))
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: 'Worker callback payload is too large.' }, { status: 413 })
    return NextResponse.json({ error: 'Worker callback body must be valid JSON.' }, { status: 400 })
  }
  const parsed = workerResultSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Worker callback payload is invalid.' }, { status: 400 })
  }

  const result = parsed.data
  const workerFailed = result.status.toLowerCase() === 'failed'
  const assets: Record<string, string> = {
    ...(result.assets ?? {}),
    ...(result.glbUrl ? { glbUrl: result.glbUrl } : {}),
    ...(result.objUrl ? { objUrl: result.objUrl } : {}),
    ...(result.stlUrl ? { stlUrl: result.stlUrl } : {}),
    ...(result.fbxUrl ? { fbxUrl: result.fbxUrl } : {}),
  }
  if (Object.values(assets).some((url) => !validAssetProtocol(url))) {
    return NextResponse.json({ error: 'Production artifact URLs must use HTTPS.' }, { status: 400 })
  }
  const metadata = result.metadata ?? null
  if (metadata && Buffer.byteLength(JSON.stringify(metadata), 'utf8') > 64 * 1024) {
    return NextResponse.json({ error: 'Worker metadata exceeds the 64 KiB limit.' }, { status: 413 })
  }

  try {
    const { db } = await import('../../../../../lib/db')
    const [updated] = await db.update(jobRecords)
      .set({
        status: workerFailed ? 'failed' : 'ready',
        assets: workerFailed ? {} : assets,
        metadata,
        outputModelKey: null,
        errorMessage: workerFailed ? (result.errorMessage || 'Mesh worker conversion failed.') : null,
        completedAt: workerFailed ? null : new Date(),
      })
      .where(and(eq(jobRecords.id, result.jobId), eq(jobRecords.status, 'converting')))
      .returning({ id: jobRecords.id })

    if (!updated) {
      const [job] = await db.select({ id: jobRecords.id, status: jobRecords.status })
        .from(jobRecords).where(eq(jobRecords.id, result.jobId)).limit(1)
      if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 })
      if (job.status === (workerFailed ? 'failed' : 'ready')) return NextResponse.json({ received: true, duplicate: true })
      return NextResponse.json({ error: `Job is ${job.status}; worker results are accepted only while converting.` }, { status: 409 })
    }
    return NextResponse.json({ received: true, jobId: updated.id, status: workerFailed ? 'failed' : 'ready' })
  } catch (error) {
    logger.error('webhook.worker_result_store_failed', error, { jobId: result.jobId, status: result.status })
    return NextResponse.json({ error: 'Could not update the job with worker results.' }, { status: 503 })
  }
}
