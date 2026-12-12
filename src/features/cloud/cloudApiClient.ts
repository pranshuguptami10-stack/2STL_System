import { reportPipelineError } from '../shared/errors/pipelineErrors';

export interface ComputeJobRequest {
  projectId: string;
  filename: string;
  mimeType: string;
}

export interface ComputeJobResponse {
  uploadUrl: string;
  jobId: string;
}

export class CloudComputeClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async getUploadUrl(request: ComputeJobRequest): Promise<ComputeJobResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/jobs/request-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });

      if (!response.ok) throw new Error(`Server returned ${response.status}`);
      return await response.json();
    } catch (error) {
      throw reportPipelineError('cloud-api', error, 'Failed to connect to GPU compute service.');
    }
  }

  async pollJobStatus(jobId: string): Promise<{ status: string; resultUrl?: string }> {
    const response = await fetch(`${this.baseUrl}/jobs/${jobId}/status`);
    return await response.json();
  }
}
