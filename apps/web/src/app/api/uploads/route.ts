import { NextResponse } from 'next/server'

export const runtime = 'nodejs'

const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])

export async function POST(request: Request) {
  try {
    const body = await request.json() as { fileName?: unknown; contentType?: unknown }
    if (typeof body.fileName !== 'string' || body.fileName.length > 255 || typeof body.contentType !== 'string' || !allowedTypes.has(body.contentType.toLowerCase())) {
      return NextResponse.json({ error: 'Provide a PNG, JPG, or WebP image file.' }, { status: 400 })
    }
    const { createPresignedUpload } = await import('../../../../lib/storage')
    const upload = await createPresignedUpload({ fileName: body.fileName, contentType: body.contentType })
    return NextResponse.json(upload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not prepare the upload.'
    const status = message.includes('Missing required storage configuration') ? 503 : 400
    return NextResponse.json({ error: status === 503 ? 'Image storage is not configured on this server.' : message }, { status })
  }
}
