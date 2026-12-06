import * as ort from 'onnxruntime-web/wasm'
import wasmAssetUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { AiSegmentationProgress } from './aiSegmentation'
import type { PipelineStage } from '../../shared/errors/pipelineErrors'

const MODEL_URL = 'https://huggingface.co/PramaLLC/BEN2/resolve/e48a20765fb421d19dcdb0bf3cc61e802ca5ec8f/BEN2_Base.onnx?download=true'
const MODEL_INPUT_SIDE = 1024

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

interface WorkerContext {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse): void
}

const context = self as unknown as WorkerContext
let session: ort.InferenceSession | null = null
let sessionPromise: Promise<ort.InferenceSession> | null = null

function sendProgress(requestId: number, progress: AiSegmentationProgress) {
  context.postMessage({ requestId, type: 'progress', progress })
}

async function downloadModel(requestId: number) {
  sendProgress(requestId, { phase: 'downloading', loadedBytes: 0 })
  let response: Response
  try {
    response = await fetch(MODEL_URL, { cache: 'force-cache' })
  } catch (error) {
    throw new AiWorkerError(
      'ai-model-download',
      'AI_MODEL_NETWORK_ERROR',
      `The local segmentation model download failed: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (!response.ok) {
    throw new AiWorkerError(
      'ai-model-download',
      'AI_MODEL_DOWNLOAD_FAILED',
      `The local segmentation model could not be downloaded (HTTP ${response.status}). Check your connection and try again.`,
    )
  }
  const totalBytes = Number(response.headers.get('content-length')) || undefined
  const reader = response.body?.getReader()
  if (!reader) {
    sendProgress(requestId, { phase: 'loading', loadedBytes: totalBytes, totalBytes })
    return new Uint8Array(await response.arrayBuffer())
  }

  const preallocated = totalBytes ? new Uint8Array(totalBytes) : null
  const chunks: Uint8Array[] = []
  let loadedBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (preallocated) {
        const writableLength = Math.min(value.length, Math.max(0, preallocated.length - loadedBytes))
        if (writableLength > 0) preallocated.set(value.subarray(0, writableLength), loadedBytes)
        if (writableLength < value.length) chunks.push(value.subarray(writableLength))
      } else {
        chunks.push(value)
      }
      loadedBytes += value.length
      sendProgress(requestId, { phase: 'downloading', loadedBytes, totalBytes })
    }
  } catch (error) {
    throw new AiWorkerError(
      'ai-model-download',
      'AI_MODEL_STREAM_INTERRUPTED',
      `The local segmentation model download was interrupted after ${loadedBytes} bytes: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (preallocated && chunks.length === 0 && preallocated.length === loadedBytes) return preallocated
  const modelBytes = new Uint8Array(loadedBytes)
  let offset = 0
  if (preallocated) {
    const copied = Math.min(loadedBytes, preallocated.length)
    modelBytes.set(preallocated.subarray(0, copied), 0)
    offset = copied
  }
  for (const chunk of chunks) {
    modelBytes.set(chunk, offset)
    offset += chunk.length
  }
  return modelBytes
}

async function loadSession(requestId: number) {
  if (session) return session
  if (sessionPromise) return sessionPromise
  sessionPromise = (async () => {
    const modelBytes = await downloadModel(requestId)
    sendProgress(requestId, { phase: 'loading', loadedBytes: modelBytes.byteLength, totalBytes: modelBytes.byteLength })
    try {
      ort.env.wasm.numThreads = 1
      ort.env.wasm.wasmPaths = { wasm: wasmAssetUrl }
      session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      })
      return session
    } catch (error) {
      throw new AiWorkerError(
        'ai-model-initialization',
        'AI_MODEL_LOAD_FAILED',
        `The model downloaded, but the browser could not initialize it: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  })()
  try {
    return await sessionPromise
  } catch (error) {
    sessionPromise = null
    throw error
  }
}

function resizePixelsToTensor(pixels: Uint8Array, width: number, height: number) {
  const planeSize = MODEL_INPUT_SIDE * MODEL_INPUT_SIDE
  const tensorData = new Float32Array(planeSize * 3)
  for (let y = 0; y < MODEL_INPUT_SIDE; y++) {
    const sourceY = (y + 0.5) * height / MODEL_INPUT_SIDE - 0.5
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(sourceY)))
    const y1 = Math.min(height - 1, y0 + 1)
    const yWeight = Math.max(0, sourceY - y0)
    for (let x = 0; x < MODEL_INPUT_SIDE; x++) {
      const sourceX = (x + 0.5) * width / MODEL_INPUT_SIDE - 0.5
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(sourceX)))
      const x1 = Math.min(width - 1, x0 + 1)
      const xWeight = Math.max(0, sourceX - x0)
      const source00 = (y0 * width + x0) * 4
      const source01 = (y0 * width + x1) * 4
      const source10 = (y1 * width + x0) * 4
      const source11 = (y1 * width + x1) * 4
      const target = y * MODEL_INPUT_SIDE + x
      for (let channel = 0; channel < 3; channel++) {
        const top = pixels[source00 + channel] * (1 - xWeight) + pixels[source01 + channel] * xWeight
        const bottom = pixels[source10 + channel] * (1 - xWeight) + pixels[source11 + channel] * xWeight
        tensorData[channel * planeSize + target] = (top * (1 - yWeight) + bottom * yWeight) / 255
      }
    }
  }
  return tensorData
}

function halfToFloat32(value: number) {
  const sign = value & 0x8000 ? -1 : 1
  const exponent = (value >> 10) & 0x1f
  const fraction = value & 0x03ff
  if (exponent === 0) return sign * Math.pow(2, -14) * (fraction / 1024)
  if (exponent === 0x1f) return fraction === 0 ? sign * Infinity : NaN
  return sign * Math.pow(2, exponent - 15) * (1 + fraction / 1024)
}

function getFloatOutput(output: ort.Tensor) {
  if (output.data instanceof Float32Array) return output.data
  if (output.type === 'float16') {
    const dataTag = Object.prototype.toString.call(output.data)
    const values = new Float32Array(output.data.length)
    if (output.data instanceof Uint16Array || dataTag === '[object Uint16Array]') {
      for (let index = 0; index < output.data.length; index++) {
        values[index] = halfToFloat32(Number(output.data[index]))
      }
      return values
    }
    if (dataTag === '[object Float16Array]') {
      for (let index = 0; index < output.data.length; index++) {
        values[index] = Number(output.data[index])
      }
      return values
    }
  }
  throw new AiWorkerError(
    'ai-inference',
    'AI_OUTPUT_INVALID',
    `The model returned an unsupported ${output.type} mask tensor with dimensions [${output.dims.join(', ')}] and data type ${Object.prototype.toString.call(output.data)}.`,
  )
}

function resizeMaskToImage(output: ort.Tensor, width: number, height: number) {
  const outputHeight = output.dims[output.dims.length - 2]
  const outputWidth = output.dims[output.dims.length - 1]
  const outputData = getFloatOutput(output)
  if (!outputWidth || !outputHeight || outputData.length < outputWidth * outputHeight) {
    throw new AiWorkerError(
      'ai-inference',
      'AI_OUTPUT_INVALID',
      `The model returned mask dimensions [${output.dims.join(', ')}] with ${outputData.length} values.`,
    )
  }
  let minimum = Infinity
  let maximum = -Infinity
  for (let index = 0; index < outputWidth * outputHeight; index++) {
    minimum = Math.min(minimum, outputData[index])
    maximum = Math.max(maximum, outputData[index])
  }
  const range = maximum - minimum
  if (!Number.isFinite(range) || range < 1e-8) {
    throw new AiWorkerError(
      'ai-inference',
      'AI_OUTPUT_EMPTY',
      'The AI model did not detect a foreground in this crop. Try another view or use threshold mode.',
    )
  }

  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const sourceY = (y + 0.5) * outputHeight / height - 0.5
    const y0 = Math.max(0, Math.min(outputHeight - 1, Math.floor(sourceY)))
    const y1 = Math.min(outputHeight - 1, y0 + 1)
    const yWeight = Math.max(0, sourceY - y0)
    for (let x = 0; x < width; x++) {
      const sourceX = (x + 0.5) * outputWidth / width - 0.5
      const x0 = Math.max(0, Math.min(outputWidth - 1, Math.floor(sourceX)))
      const x1 = Math.min(outputWidth - 1, x0 + 1)
      const xWeight = Math.max(0, sourceX - x0)
      const top = outputData[y0 * outputWidth + x0] * (1 - xWeight) +
        outputData[y0 * outputWidth + x1] * xWeight
      const bottom = outputData[y1 * outputWidth + x0] * (1 - xWeight) +
        outputData[y1 * outputWidth + x1] * xWeight
      const value = (top * (1 - yWeight) + bottom * yWeight - minimum) / range
      mask[y * width + x] = Math.round(Math.max(0, Math.min(1, value)) * 255)
    }
  }
  return mask
}

async function segment(request: WorkerRequest) {
  if (!Number.isInteger(request.width) || !Number.isInteger(request.height) ||
    request.width < 1 || request.height < 1 || request.pixels.length !== request.width * request.height * 4) {
    throw new AiWorkerError('ai-inference', 'AI_INPUT_INVALID', 'The selected image crop has invalid pixel data.')
  }
  const loadedSession = await loadSession(request.requestId)
  sendProgress(request.requestId, { phase: 'segmenting' })
  const inputData = resizePixelsToTensor(request.pixels, request.width, request.height)
  const input = new ort.Tensor('float32', inputData, [1, 3, MODEL_INPUT_SIDE, MODEL_INPUT_SIDE])
  const outputs = await loadedSession.run({ [loadedSession.inputNames[0]]: input })
  const output = outputs[loadedSession.outputNames[0]]
  if (!(output instanceof ort.Tensor)) {
    throw new AiWorkerError('ai-inference', 'AI_OUTPUT_INVALID', 'The segmentation model did not return a tensor mask.')
  }
  return resizeMaskToImage(output, request.width, request.height)
}

class AiWorkerError extends Error {
  constructor(
    readonly stage: PipelineStage,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

context.onmessage = async (event) => {
  const request = event.data
  try {
    const mask = await segment(request)
    context.postMessage({
      requestId: request.requestId,
      type: 'result',
      mask,
      width: request.width,
      height: request.height,
    })
  } catch (error) {
    const failure = error instanceof AiWorkerError
      ? error
      : new AiWorkerError(
        'ai-inference',
        'AI_SEGMENTATION_FAILED',
        error instanceof Error ? error.message : String(error),
      )
    context.postMessage({
      requestId: request.requestId,
      type: 'error',
      stage: failure.stage,
      code: failure.code,
      message: failure.message,
    })
  }
}
