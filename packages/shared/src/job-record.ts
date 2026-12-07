export const jobStatuses = ['queued', 'processing', 'completed', 'failed'] as const

export type JobStatus = (typeof jobStatuses)[number]

/** Persisted state for one asynchronous image-to-3D conversion. */
export interface JobRecord {
  id: string
  status: JobStatus
  inputImageKey: string
  outputModelKey: string | null
  falRequestId: string | null
  errorMessage: string | null
  createdAt: Date
  updatedAt: Date
  completedAt: Date | null
}
