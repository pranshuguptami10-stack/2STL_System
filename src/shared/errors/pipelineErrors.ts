export type PipelineStage =
  | 'upload-validation'
  | 'upload-read'
  | 'image-decode'
  | 'image-canvas'
  | 'image-crop'
  | 'threshold-mask'
  | 'ai-model-download'
  | 'ai-model-initialization'
  | 'ai-inference'
  | 'ai-seed-generation'
  | 'contour-tracing'
  | 'outline-preview'
  | 'contour-validation'
  | 'dimension-validation'
  | 'polygon-triangulation'
  | 'geometry-extrusion'
  | 'mesh-validation'
  | 'geometry-bounds'
  | 'stl-export'
  | 'obj-export'
  | 'project-image-encoding'
  | 'project-load'
  | 'project-storage'

export type PipelineContext = Record<string, string | number | boolean | null | undefined>

const stageComponents: Record<PipelineStage, string> = {
  'upload-validation': 'Image upload validation',
  'upload-read': 'Image file reader',
  'image-decode': 'Browser image decoder',
  'image-canvas': 'Canvas image processing',
  'image-crop': 'Interactive image crop',
  'threshold-mask': 'Threshold mask builder',
  'ai-model-download': 'Local AI model downloader',
  'ai-model-initialization': 'BEN2 model runtime',
  'ai-inference': 'BEN2 foreground segmenter',
  'ai-seed-generation': 'AI seed image builder',
  'contour-tracing': 'Contour tracer',
  'outline-preview': 'Outline preview renderer',
  'contour-validation': 'Contour validator',
  'dimension-validation': 'Dimension validator',
  'polygon-triangulation': 'Polygon triangulator',
  'geometry-extrusion': '3D extrusion generator',
  'mesh-validation': '3D mesh validator',
  'geometry-bounds': 'Generated geometry bounds',
  'stl-export': 'STL exporter',
  'obj-export': 'OBJ exporter',
  'project-image-encoding': 'Project image encoder',
  'project-load': 'Project loader',
  'project-storage': 'Local project storage',
}

export class PipelineError extends Error {
  readonly component: string

  constructor(
    readonly stage: PipelineStage,
    readonly code: string,
    readonly userMessage: string,
    diagnosticMessage: string,
    options?: ErrorOptions,
  ) {
    super(diagnosticMessage, options)
    this.name = 'PipelineError'
    this.component = stageComponents[stage]
  }
}

export function wrapPipelineError(
  stage: PipelineStage,
  error: unknown,
  userMessage: string,
  code = `${stage.replace(/-/g, '_').toUpperCase()}_FAILED`,
): PipelineError {
  if (error instanceof PipelineError) return error
  const cause = error instanceof Error ? error : new Error(String(error))
  return new PipelineError(stage, code, userMessage, cause.message, { cause })
}

export function reportPipelineError(
  stage: PipelineStage,
  error: unknown,
  userMessage: string,
  context: PipelineContext = {},
): PipelineError {
  const failure = wrapPipelineError(stage, error, userMessage)
  console.error(`[Image2Print] ${failure.component} failed`, {
    code: failure.code,
    stage: failure.stage,
    component: failure.component,
    diagnostic: failure.message,
    userMessage: failure.userMessage,
    cause: failure.cause instanceof Error
      ? { name: failure.cause.name, message: failure.cause.message, stack: failure.cause.stack }
      : failure.cause,
    stack: failure.stack,
    context,
  })
  return failure
}
