import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobRecords } from '../../../../db/schema'
import { logger } from '../../../../../lib/logger'

export const runtime = 'nodejs'

const paramsSchema = z.object({ id: z.string().uuid() })

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const parsed = paramsSchema.safeParse(await context.params)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid job ID.' }, { status: 400 })

  try {
    const { db } = await import('../../../../../lib/db')
    const [job] = await db.select({
      id: jobRecords.id,
      status: jobRecords.status,
      preset: jobRecords.preset,
      assets: jobRecords.assets,
      metadata: jobRecords.metadata,
      outputModelKey: jobRecords.outputModelKey,
      errorMessage: jobRecords.errorMessage,
      createdAt: jobRecords.createdAt,
      updatedAt: jobRecords.updatedAt,
      completedAt: jobRecords.completedAt,
    }).from(jobRecords).where(eq(jobRecords.id, parsed.data.id)).limit(1)

    if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 })
    const assets = { ...job.assets }
    if (job.outputModelKey && !assets.glbUrl) {
      assets.glbUrl = await (await import('../../../../../lib/storage')).createPresignedDownload(job.outputModelKey)
    }
    return NextResponse.json({ ...job, assets, outputUrl: assets.glbUrl ?? null })
  } catch (error) {
    logger.error('jobs.read_failed', error, { jobId: parsed.data.id })
    return NextResponse.json({ error: 'Could not read job status.' }, { status: 503 })
  }
}
