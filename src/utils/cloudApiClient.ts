import { reportPipelineError } from '../../shared/errors/pipelineErrors'

export interface ComputeJobRequest {
  projectId: string
  filename: string
  mimeType: string
}

export interface ComputeJobResponse {
  uploadUrl: string
  jobId: string
  downloadUrl?: string
  expiresInSeconds: number
}

export class CloudComputeClient {
  private baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
  }

  async getUploadUrl(request: ComputeJobRequest): Promise<ComputeJobResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/jobs/request-upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw reportPipelineError(
          'cloud-api',
          errorText || new Error('Unknown error'),
          'Failed to connect to GPU compute service.'
        )
      }

      return await response.json()
    } catch (error) {
      throw reportPipelineError('cloud-api', error, 'Failed to connect to GPU compute service.')
    }
  }

  async pollJobStatus(jobId: string): Promise<{ status: string; resultUrl?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/jobs/${jobId}/status`)

      if (!response.ok) {
        return { status: 'error', resultUrl: undefined }
      }

      return await response.json()
    } catch (error) {
      console.error('Error polling job status:', error)
      return { status: 'error', resultUrl: undefined }
    }
  }
}
