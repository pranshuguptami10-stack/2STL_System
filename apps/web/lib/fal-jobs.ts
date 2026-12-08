import 'server-only'

import { fal } from '@fal-ai/client'
import type { JobPreset } from '@image2print/shared'
import { createPresignedDownload } from './storage'
import { createFalCallbackToken } from './webhook-auth'

const MODEL_ID = process.env.FAL_MODEL_ID?.trim() || 'hitem3d/hi3d/v3.0/image-to-3d'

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

export function getFalInferenceInput(preset: JobPreset, imageUrl: string) {
  return {
    image_url: imageUrl,
    export_format: 'glb',
    model: 'hi3dv3.0',
    resolution: preset === 'game_asset' ? '2048quality' : '2048master',
    face_count: preset === 'game_asset' ? 2_000_000 : 5_000_000,
    enable_texture: preset === 'game_asset',
    enable_pbr: preset === 'game_asset',
  }
}

export async function submitFalJob(jobId: string, preset: JobPreset, inputImageKey: string) {
  const falKey = process.env.FAL_KEY?.trim()
  if (!falKey) throw new Error('FAL_KEY is not configured.')
  const imageUrl = await createPresignedDownload(inputImageKey, 3600)
  fal.config({ credentials: falKey })
  return fal.queue.submit(MODEL_ID, {
    input: getFalInferenceInput(preset, imageUrl),
    webhookUrl: getWebhookUrl(jobId),
  })
}
