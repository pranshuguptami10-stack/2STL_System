export const jobStatuses = ['queued', 'generating', 'converting', 'processing', 'completed', 'ready', 'failed'] as const

export type JobStatus = (typeof jobStatuses)[number]
export const jobPresets = ['game_asset', '3d_print'] as const
export type JobPreset = (typeof jobPresets)[number]

export type JobAssets = Record<string, string>
export type JobMetadata = Record<string, unknown>

/** Persisted state for one asynchronous image-to-3D conversion. */
export interface JobRecord {
  id: string
  status: JobStatus
  preset: JobPreset
  assets: JobAssets
  metadata: JobMetadata | null
  browserSessionId: string | null
  inputImageKey: string
  outputModelKey: string | null
  falRequestId: string | null
  errorMessage: string | null
  createdAt: Date
  updatedAt: Date
  completedAt: Date | null
}
