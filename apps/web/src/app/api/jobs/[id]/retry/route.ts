import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobRecords } from '../../../../../db/schema'
import { getBrowserSessionId } from '../../../../../../lib/job-session'
import { submitFalJob } from '../../../../../../lib/fal-jobs'
import { logger } from '../../../../../../lib/logger'

export const runtime = 'nodejs'
export const maxDuration = 60

const paramsSchema = z.object({ id: z.string().uuid() })

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const parsed = paramsSchema.safeParse(await context.params)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid job ID.' }, { status: 400 })
  const browserSessionId = getBrowserSessionId(request)
  if (!browserSessionId) return NextResponse.json({ error: 'Job not found.' }, { status: 404 })

  try {
    const { db } = await import('../../../../../../lib/db')
    const [job] = await db.select({
      id: jobRecords.id,
      status: jobRecords.status,
      preset: jobRecords.preset,
      inputImageKey: jobRecords.inputImageKey,
    }).from(jobRecords)
      .where(and(eq(jobRecords.id, parsed.data.id), eq(jobRecords.browserSessionId, browserSessionId)))
      .limit(1)

    if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 })
    if (job.status !== 'failed') {
      return NextResponse.json({ error: 'Only failed jobs can be retried.' }, { status: 409 })
    }

    const [claimed] = await db.update(jobRecords)
      .set({ status: 'queued', falRequestId: null, assets: {}, metadata: null, errorMessage: null, completedAt: null })
      .where(and(
        eq(jobRecords.id, job.id),
        eq(jobRecords.browserSessionId, browserSessionId),
        eq(jobRecords.status, 'failed'),
      ))
      .returning({ id: jobRecords.id })
    if (!claimed) return NextResponse.json({ error: 'This job has already been retried.' }, { status: 409 })

    try {
      const submission = await submitFalJob(job.id, job.preset, job.inputImageKey)
      await db.update(jobRecords)
        .set({ falRequestId: submission.request_id, status: 'generating' })
        .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'queued')))
      return NextResponse.json({ jobId: job.id, status: 'generating' }, { status: 202 })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not resubmit the fal.ai request.'
      logger.error('jobs.retry_fal_submission_failed', error, { jobId: job.id, preset: job.preset })
      await db.update(jobRecords)
        .set({ status: 'failed', errorMessage: message.slice(0, 1000) })
        .where(and(eq(jobRecords.id, job.id), eq(jobRecords.status, 'queued')))
      return NextResponse.json({ error: 'The retry could not be submitted. Please try again.' }, { status: 502 })
    }
  } catch (error) {
    logger.error('jobs.retry_failed', error, { jobId: parsed.data.id })
    return NextResponse.json({ error: 'Could not retry this job right now.' }, { status: 503 })
  }
}
