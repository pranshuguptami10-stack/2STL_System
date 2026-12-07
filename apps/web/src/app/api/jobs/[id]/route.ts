import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobRecords } from '../../../../db/schema'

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
      outputModelKey: jobRecords.outputModelKey,
      errorMessage: jobRecords.errorMessage,
      createdAt: jobRecords.createdAt,
      updatedAt: jobRecords.updatedAt,
      completedAt: jobRecords.completedAt,
    }).from(jobRecords).where(eq(jobRecords.id, parsed.data.id)).limit(1)

    if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 })
    const outputUrl = job.outputModelKey
      ? await (await import('../../../../../lib/storage')).createPresignedDownload(job.outputModelKey)
      : null
    return NextResponse.json({ ...job, outputUrl })
  } catch (error) {
    console.error('Failed to read conversion job', error)
    return NextResponse.json({ error: 'Could not read job status.' }, { status: 503 })
  }
}
