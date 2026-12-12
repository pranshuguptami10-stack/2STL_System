import { PipelineStage, wrapPipelineError } from '../shared/errors/pipelineErrors'

/**
 * Ensures a canvas context is available.
 * @param canvas The canvas element
 * @param stage The pipeline stage for error reporting
 */
export function getCanvasContext(
  canvas: HTMLCanvasElement,
  contextType: '2d' | 'bitmaprenderer' | 'webgl' | 'webgl2',
  stage: PipelineStage
): CanvasRenderingContext2D | ImageBitmapRenderingContext | WebGLRenderingContext | WebGL2RenderingContext {
  const context = canvas.getContext(contextType)
  if (!context) {
    throw wrapPipelineError(
      stage,
      new Error(`Could not get canvas context "${contextType}"`),
      `Your browser does not support the required ${contextType} graphics engine for this task.`
    )
  }
  return context
}

/**
 * Validates image dimensions and type for processing.
 */
export function validateAndProcessImage(file: File): { valid: boolean; error?: string } {
  // Matches Image2Print restrictions: 15MB, PNG/JPG/WebP
  const MAX_SIZE = 15 * 1024 * 1024
  const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

  if (file.size > MAX_SIZE) {
    return { valid: false, error: 'Choose an image smaller than 15 MB.' }
  }

  if (!ACCEPTED_TYPES.includes(file.type)) {
    return { valid: false, error: 'Choose a PNG, JPEG, or WebP image.' }
  }

  if (file.size === 0) {
    return { valid: false, error: 'The uploaded file is empty.' }
  }

  return { valid: true }
}
