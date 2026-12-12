import type { ImageSettings, Point, ProcessedImage } from '../../shared/types'
import { PipelineError, wrapPipelineError } from '../../shared/errors/pipelineErrors'

const MAX_SIDE = 360

/**
 * Read cropped image data from canvas with proper error handling.
 * Extracts normalized crop region coordinates and processes pixel data.
 */
export function readCroppedImageData(
  image: HTMLImageElement,
  width: number,
  height: number,
  settings: ImageSettings
): Promise<ProcessedImage> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })

    if (!context) {
      reject(
        wrapPipelineError(
          'image-canvas',
          new Error('Canvas context unavailable'),
          'Your browser could not start image processing. Try a current browser with hardware acceleration enabled.',
          'CANVAS_CONTEXT_UNAVAILABLE'
        )
      )
      return
    }

    // Normalize crop region to absolute pixels if needed
    let cropX = 0, cropY = 0, cropW = width, cropH = height

    if (settings.cropRegion) {
      cropX = Math.max(0, Math.min(width, settings.cropRegion.x * width))
      cropY = Math.max(0, Math.min(height, settings.cropRegion.y * height))
      cropW = Math.max(1, Math.min(width - cropX, settings.cropRegion.width * width))
      cropH = Math.max(1, Math.min(height - cropY, settings.cropRegion.height * height))
    }

    try {
      context.drawImage(
        image,
        cropX,
        cropY,
        cropW,
        cropH,
        0,
        0,
        width,
        height
      )
      const pixels = context.getImageData(0, 0, width, height)

      // Apply brightness and contrast preprocessing
      const contrastFactor = (259 * (settings.contrast + 255)) / (255 * (259 - settings.contrast))
      const luminance = (index: number) => {
        const alpha = pixels.data[index + 3] / 255
        const value = (
          0.2126 * pixels.data[index] +
          0.7152 * pixels.data[index + 1] +
          0.0722 * pixels.data[index + 2]
        ) * alpha + 255 * (1 - alpha)
        return Math.max(0, Math.min(255, contrastFactor * (value - 128) + 128 + settings.brightness))
      }

      // Build mask based on threshold
      const mask = new Uint8Array(width * height)
      let foregroundCount = 0

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = (y * width + x) * 4
          let foreground = settings.polarity === 'dark'
            ? luminance(index) < settings.threshold
            : luminance(index) >= settings.threshold
          if (settings.invert) foreground = !foreground
          mask[y * width + x] = foreground ? 1 : 0
          if (foreground) foregroundCount++
        }
      }

      // Apply noise cleanup
      const cleanupLevel = settings.cleanup ?? 3
      let processedMask = mask

      if (!Number.isInteger(cleanupLevel) || cleanupLevel < 0 || cleanupLevel > 10) {
        throw new Error('Noise cleanup level must be an integer from 0 to 10.')
      }

      if (cleanupLevel > 0) {
        processedMask = applyNoiseCleanup(mask, width, height, cleanupLevel)
      }

      // Generate preview URLs
      const previewUrl = createPreviewUrl(processedMask, width, height, 'thumbnail')
      const maskPreviewUrl = createPreviewUrl(processedMask, width, height, 'mask')

      resolve(createProcessedImage(processedMask, width, height, cleanupLevel, canvas, true, previewUrl, maskPreviewUrl))
    } catch (error) {
      reject(wrapPipelineError(
        'image-canvas',
        error,
        'Image processing could not be completed. Try a different image or adjust its settings.',
        'IMAGE_PROCESSING_FAILED'
      ))
    }
  })
}

/**
 * Apply noise cleanup to mask by removing small isolated pixels
 */
function applyNoiseCleanup(
  mask: Uint8Array,
  width: number,
  height: number,
  level: number
): Uint8Array {
  const result = new Uint8Array(mask.length)

  // Simple mode: remove single-pixel isolation
  // Aggressive mode: remove small connected components
  const kernelSize = Math.max(1, Math.min(level, 5))

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const isForeground = mask[index] === 1

      if (!isForeground) {
        result[index] = 0
        continue
      }

      // Count foreground neighbors in a small kernel
      let neighborCount = 0
      const startY = Math.max(0, y - kernelSize)
      const endY = Math.min(height - 1, y + kernelSize)
      const startX = Math.max(0, x - kernelSize)
      const endX = Math.min(width - 1, x + kernelSize)

      for (let j = startY; j <= endY; j++) {
        for (let i = startX; i <= endX; i++) {
          if (i === x && j === y) continue
          const nIndex = j * width + i
          if (mask[nIndex] === 1) neighborCount++
        }
      }

      // Keep foreground pixel if it has enough neighbors (not isolated)
      // Remove if too isolated (noise)
      const minNeighbors = Math.max(1, 4 - level) // lower level = stricter cleanup
      result[index] = neighborCount >= minNeighbors ? 1 : 0
    }
  }

  return result
}

/**
 * Create a preview URL from mask data
 */
function createPreviewUrl(
  mask: Uint8Array,
  width: number,
  height: number,
  type: 'thumbnail' | 'mask'
): string {
  // Create canvas with mask visualization
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return '/placeholder-mask.png'

  // Fill background
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  // Draw mask
  ctx.fillStyle = '#000000'
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 1) {
        ctx.fillStyle = '#000000'
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }

  return canvas.toDataURL('image/png')
}

/**
 * Create ProcessedImage with preview generation
 */
function createProcessedImage(
  mask: Uint8Array,
  width: number,
  height: number,
  cleanupLevel: number,
  canvas: HTMLCanvasElement,
  hasPreview: boolean,
  previewUrl?: string,
  maskPreviewUrl?: string
): ProcessedImage {
  const preview = previewUrl || createPreviewUrl(mask, width, height, 'thumbnail')
  const maskPreview = maskPreviewUrl || createPreviewUrl(mask, width, height, 'mask')

  return {
    previewUrl: preview,
    maskPreviewUrl: maskPreview,
    texturePreviewUrl: undefined,
    contours: [],
    width,
    height
  }
}
