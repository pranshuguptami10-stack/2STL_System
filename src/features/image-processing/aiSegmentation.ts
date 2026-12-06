import type { PipelineStage } from '../../shared/errors/pipelineErrors'

export interface ForegroundMask {
  data: Uint8Array
  width: number
  height: number
}

export interface AiSegmentationProgress {
  phase: 'downloading' | 'loading' | 'segmenting'
  loadedBytes?: number
  totalBytes?: number
}

interface WorkerRequest {
  requestId: number
  width: number
  height: number
  pixels: Uint8Array
}

type WorkerResponse =
  | { requestId: number; type: 'progress'; progress: AiSegmentationProgress }
  | { requestId: number; type: 'result'; mask: Uint8Array; width: number; height: number }
  | { requestId: number; type: 'error'; stage: PipelineStage; code: string; message: string }

interface PendingRequest {
  resolve: (mask: ForegroundMask) => void
  reject: (error: AiSegmentationError) => void
  onProgress: (progress: AiSegmentationProgress) => void
}

export class AiSegmentationError extends Error {
  constructor(
    readonly stage: PipelineStage,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'AiSegmentationError'
  }
}

let worker: Worker | null = null
let nextRequestId = 1
const pendingRequests = new Map<number, PendingRequest>()

function rejectPendingRequests(error: AiSegmentationError) {
  for (const request of pendingRequests.values()) request.reject(error)
  pendingRequests.clear()
}

function getWorker() {
  if (worker) return worker
  try {
    worker = new Worker(new URL('./segmentation.worker.ts', import.meta.url), { type: 'module' })
  } catch (error) {
    throw new AiSegmentationError(
      'ai-model-initialization',
      'AI_WORKER_CREATE_FAILED',
      error instanceof Error ? error.message : String(error),
    )
  }
  worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const response = event.data
    const request = pendingRequests.get(response.requestId)
    if (!request) return
    if (response.type === 'progress') {
      request.onProgress(response.progress)
    } else {
      pendingRequests.delete(response.requestId)
      if (response.type === 'result') {
        request.resolve({ data: response.mask, width: response.width, height: response.height })
      } else {
        request.reject(new AiSegmentationError(response.stage, response.code, response.message))
      }
    }
  })
  worker.addEventListener('error', (event: ErrorEvent) => {
    const error = new AiSegmentationError(
      'ai-model-initialization',
      'AI_WORKER_FAILED',
      event.message || 'The browser worker for local AI segmentation stopped unexpectedly.',
    )
    rejectPendingRequests(error)
    worker?.terminate()
    worker = null
  })
  worker.addEventListener('messageerror', () => {
    rejectPendingRequests(new AiSegmentationError(
      'ai-inference',
      'AI_WORKER_MESSAGE_FAILED',
      'The browser could not exchange image data with the local segmentation worker.',
    ))
    worker?.terminate()
    worker = null
  })
  return worker
}

export function segmentForeground(
  pixels: ImageData,
  onProgress: (progress: AiSegmentationProgress) => void,
): Promise<ForegroundMask> {
  const requestId = nextRequestId++
  return new Promise((resolve, reject) => {
    const requestWorker = getWorker()
    pendingRequests.set(requestId, {
      resolve,
      reject,
      onProgress,
    })
    const request: WorkerRequest = {
      requestId,
      width: pixels.width,
      height: pixels.height,
      pixels: new Uint8Array(pixels.data),
    }
    try {
      requestWorker.postMessage(request)
    } catch (error) {
      pendingRequests.delete(requestId)
      reject(new AiSegmentationError(
        'ai-inference',
        'AI_WORKER_SEND_FAILED',
        error instanceof Error ? error.message : String(error),
      ))
    }
  })
}
