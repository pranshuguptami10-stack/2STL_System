import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { fal } from '@fal-ai/client'
import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobPresets } from '@image2print/shared'
import { jobRecords } from '../../../db/schema'
import { createFalCallbackToken } from '../../../../lib/webhook-auth'
import { getBrowserSessionId, setBrowserSessionCookie } from '../../../../lib/job-session'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const acceptedMimeTypes = ['image/png', 'image/jpeg', 'image/webp'] as const
const uploadSchema = z.object({
  image: z.custom<File>((file) => typeof file === 'object' && file !== null
    && typeof (file as File).arrayBuffer === 'function'
    && typeof (file as File).name === 'string'
    && typeof (file as File).size === 'number')
    .refine((file) => file.size > 0, 'The image file is empty.')
    .refine((file) => file.size <= MAX_IMAGE_BYTES, 'Image files must be 10 MB or smaller.')
    .refine((file) => acceptedMimeTypes.includes(file.type as (typeof acceptedMimeTypes)[number]), 'Upload a PNG, JPG, or WebP image.'),
  preset: z.enum(jobPresets).default('3d_print'),
})

const MODEL_ID = process.env.FAL_MODEL_ID?.trim() || 'hitem3d/hi3d/v3.0/image-to-3d'

export async function GET(request: Request) {
  const browserSessionId = getBrowserSessionId(request)
  if (!browserSessionId) {
    return NextResponse.json({ jobs: [] }, { headers: { 'Cache-Control': 'private, no-store' } })
  }
  try {
    const { db } = await import('../../../../lib/db')
    const jobs = await db.select({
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
    }).from(jobRecords)
      .where(eq(jobRecords.browserSessionId, browserSessionId))
      .orderBy(desc(jobRecords.createdAt))
      .limit(10)

    const { createPresignedDownload } = await import('../../../../lib/storage')
    const recentJobs = await Promise.all(jobs.map(async ({ outputModelKey, ...job }) => {
      const assets = { ...job.assets }
      if (outputModelKey && !assets.glbUrl) assets.glbUrl = await createPresignedDownload(outputModelKey)
      return { ...job, assets, outputUrl: assets.glbUrl ?? null }
    }))
    return NextResponse.json({ jobs: recentJobs }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('Failed to list recent conversion jobs', error)
    return NextResponse.json({ error: 'Could not list recent jobs.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
}

function getWebhookUrl(jobId: string) {
  const appUrl = process.env.APP_URL?.trim()
  if (!appUrl) throw new Error('APP_URL is required to configure the fal webhook.')
  const webhook = new URL('/api/webhooks/fal', appUrl)
  webhook.searchParams.set('jobId', jobId)
  webhook.searchParams.set('token', createFalCallbackToken(jobId))
  if (process.env.NODE_ENV === 'production' && webhook.protocol !== 'https:') {
    throw new Error('APP_URL must use HTTPS in production.')
  }
  return webhook.toString()
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MAX_IMAGE_BYTES + 64 * 1024) {
    return NextResponse.json({ error: 'Image files must be 10 MB or smaller.' }, { status: 413 })
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Send image and preset as multipart form data.' }, { status: 400 })
  }

  const parsed = uploadSchema.safeParse({ image: formData.get('image'), preset: formData.get('preset') ?? undefined })
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid job submission.' }, { status: 400 })
  }

  const { image, preset } = parsed.data
  const imageHead = new Uint8Array(await image.slice(0, 12).arrayBuffer())
  const isPng = image.type === 'image/png' && imageHead.length >= 8
    && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => imageHead[index] === byte)
  const isJpeg = image.type === 'image/jpeg' && imageHead[0] === 0xff && imageHead[1] === 0xd8 && imageHead[2] === 0xff
  const isWebp = image.type === 'image/webp' && imageHead.length >= 12
    && String.fromCharCode(...imageHead.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...imageHead.slice(8, 12)) === 'WEBP'
  if (!isPng && !isJpeg && !isWebp) {
    return NextResponse.json({ error: 'The image contents do not match a PNG, JPG, or WebP file.' }, { status: 400 })
  }
  const browserSessionId = getBrowserSessionId(request) ?? randomUUID()
  const jobId = randomUUID()
  const imageExtension = image.type === 'image/jpeg' ? 'jpg' : image.type.slice('image/'.length)
  const inputImageKey = `jobs/${jobId}/input/source.${imageExtension}`

  let db: typeof import('../../../../lib/db').db
  try {
    const storage = await import('../../../../lib/storage')
    const database = await import('../../../../lib/db')
    db = database.db
    await storage.putPrivateObject({
      objectKey: inputImageKey,
      contentType: image.type,
      body: new Uint8Array(await image.arrayBuffer()),
    })
  } catch (error) {
    console.error('Failed to store job input image', error)
    return NextResponse.json({ error: 'Could not upload the image. Check server storage configuration.' }, { status: 503 })
  }

  try {
    await db.insert(jobRecords).values({ id: jobId, inputImageKey, browserSessionId, preset, status: 'queued' })
  } catch (error) {
    console.error('Failed to create queued job', error)
    const { deletePrivateObject } = await import('../../../../lib/storage')
    await deletePrivateObject(inputImageKey).catch((cleanupError) => console.error('Failed to clean up orphaned input image', cleanupError))
    return NextResponse.json({ error: 'Could not create the job. Check database configuration.' }, { status: 503 })
  }

  try {
    const falKey = process.env.FAL_KEY?.trim()
    if (!falKey) throw new Error('FAL_KEY is not configured.')
    const storage = await import('../../../../lib/storage')
    const imageUrl = await storage.createPresignedDownload(inputImageKey, 3600)
    fal.config({ credentials: falKey })
    const submission = await fal.queue.submit(MODEL_ID, {
      input: {
        image_url: imageUrl,
        export_format: 'glb',
        model: 'hi3dv3.0',
        resolution: preset === 'game_asset' ? '2048quality' : '2048master',
        face_count: preset === 'game_asset' ? 2_000_000 : 5_000_000,
        enable_texture: preset === 'game_asset',
        enable_pbr: preset === 'game_asset',
      },
      webhookUrl: getWebhookUrl(jobId),
    })
    await db.update(jobRecords)
      .set({ falRequestId: submission.request_id, status: 'generating' })
      .where(eq(jobRecords.id, jobId))
    return setBrowserSessionCookie(NextResponse.json({ jobId }, { status: 202 }), browserSessionId)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not submit the fal.ai request.'
    console.error('Failed to submit job to fal.ai', error)
    await db.update(jobRecords)
      .set({ status: 'failed', errorMessage: message.slice(0, 1000) })
      .where(eq(jobRecords.id, jobId))
    return setBrowserSessionCookie(NextResponse.json({ error: 'The job was created but could not be submitted for generation.', jobId }, { status: 502 }), browserSessionId)
  }
}
