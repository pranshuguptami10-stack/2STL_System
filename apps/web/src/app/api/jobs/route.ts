import { NextResponse } from 'next/server'
import { jobRecords } from '../../../db/schema'

export const runtime = 'nodejs'

const allowedPresets = new Set(['game_asset', '3d_print'])
const storageKeyPattern = /^jobs\/[a-f0-9-]+\/input\/[a-zA-Z0-9._-]+$/i

export async function POST(request: Request) {
  let body: { inputImageKey?: unknown; preset?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }

  if (typeof body.inputImageKey !== 'string' || !storageKeyPattern.test(body.inputImageKey)) {
    return NextResponse.json({ error: 'A valid uploaded image key is required.' }, { status: 400 })
  }
  if (typeof body.preset !== 'string' || !allowedPresets.has(body.preset)) {
    return NextResponse.json({ error: 'Choose either the game_asset or 3d_print preset.' }, { status: 400 })
  }

  try {
    const { db } = await import('../../../../lib/db')
    const [job] = await db.insert(jobRecords).values({ inputImageKey: body.inputImageKey }).returning({ id: jobRecords.id })
    return NextResponse.json({ id: job.id, status: 'queued', preset: body.preset }, { status: 201 })
  } catch (error) {
    console.error('Failed to create conversion job', error)
    return NextResponse.json({ error: 'Could not create a job. Check the database configuration and try again.' }, { status: 503 })
  }
}
