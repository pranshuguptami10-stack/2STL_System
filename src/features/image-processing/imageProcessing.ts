import type { CropRegion, ImageSettings, Point, ProcessedImage } from '../../shared/types'
import { PipelineError, wrapPipelineError } from '../../shared/errors/pipelineErrors'

const MAX_SIDE = 360
const MIN_CONTOUR_AREA = 8
const MAX_FILE_BYTES = 15 * 1024 * 1024

export function validateImageFile(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose an image smaller than 15 MB.')
}

function polygonArea(points: Point[]) {
  return points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length]
    return area + point[0] * next[1] - next[0] * point[1]
  }, 0) / 2
}

function simplifyOpenContour(points: Point[], toleranceSquared: number): Point[] {
  const kept = new Uint8Array(points.length)
  kept[0] = 1
  kept[points.length - 1] = 1
  const pending: Array<[number, number]> = [[0, points.length - 1]]
  while (pending.length) {
    const [start, end] = pending.pop()!
    const [startX, startY] = points[start]
    const [endX, endY] = points[end]
    const dx = endX - startX
    const dy = endY - startY
    const lengthSquared = dx * dx + dy * dy
    let farthest = -1
    let maxDistance = toleranceSquared
    for (let index = start + 1; index < end; index++) {
      const [x, y] = points[index]
      const projection = lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - startX) * dx + (y - startY) * dy) / lengthSquared))
      const distanceX = x - (startX + projection * dx)
      const distanceY = y - (startY + projection * dy)
      const distance = distanceX * distanceX + distanceY * distanceY
      if (distance > maxDistance) {
        maxDistance = distance
        farthest = index
      }
    }
    if (farthest >= 0) {
      kept[farthest] = 1
      pending.push([start, farthest], [farthest, end])
    }
  }
  return points.filter((_, index) => kept[index] === 1)
}

/**
 * Apply contrast stretching and normalization to AI mask data
 * Enhances foreground/background separation before thresholding
 */
function stretchContrast(
  alphaMask: Uint8Array,
  width: number,
  height: number,
  settings: ImageSettings
): Uint8Array {
  const mask = new Uint8Array(alphaMask.length)

  // Find min/max values in the mask
  let minVal = 255
  let maxVal = 0
  for (let i = 0; i < alphaMask.length; i++) {
    const val = alphaMask[i]
    if (val < minVal) minVal = val
    if (val > maxVal) maxVal = val
  }

  // Apply linear contrast stretching if there's variation
  const range = maxVal - minVal
  if (range > 0) {
    for (let i = 0; i < alphaMask.length; i++) {
      // Stretch to full 0-255 range
      const stretched = ((alphaMask[i] - minVal) / range) * 255
      mask[i] = Math.round(stretched)
    }
  } else {
    // Uniform mask - keep as-is
    mask.set(alphaMask)
  }

  // Apply brightness adjustment if needed
  if (settings.brightness !== 0) {
    const brightnessFactor = settings.brightness / 100
    for (let i = 0; i < mask.length; i++) {
      let val = mask[i] + brightnessFactor * 255
      mask[i] = Math.max(0, Math.min(255, val))
    }
  }

  return mask
}

function contourSelfIntersects(points: Point[]) {
  const orient = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const onSegment = (a: Point, b: Point, point: Point) =>
    Math.abs(orient(a, b, point)) <= 1e-8 &&
    point[0] >= Math.min(a[0], b[0]) - 1e-8 &&
    point[0] <= Math.max(a[0], b[0]) + 1e-8 &&
    point[1] >= Math.min(a[1], b[1]) - 1e-8 &&
    point[1] <= Math.max(a[1], b[1]) + 1e-8
  const segments = points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    return {
      index,
      a: point,
      b: next,
      minX: Math.min(point[0], next[0]),
      maxX: Math.max(point[0], next[0]),
      minY: Math.min(point[1], next[1]),
      maxY: Math.max(point[1], next[1]),
    }
  }).sort((a, b) => a.minX - b.minX || a.minY - b.minY)
  const active: typeof segments = []
  for (const segment of segments) {
    for (let index = active.length - 1; index >= 0; index--) {
      if (active[index].maxX < segment.minX - 1e-8) active.splice(index, 1)
    }
    for (const candidate of active) {
      if (candidate.maxY < segment.minY - 1e-8 || segment.maxY < candidate.minY - 1e-8) continue
      if (candidate.index === segment.index ||
        (candidate.index + 1) % points.length === segment.index ||
        (segment.index + 1) % points.length === candidate.index) continue
      const abC = orient(candidate.a, candidate.b, segment.a)
      const abD = orient(candidate.a, candidate.b, segment.b)
      const cdA = orient(segment.a, segment.b, candidate.a)
      const cdB = orient(segment.a, segment.b, candidate.b)
      if (((abC > 1e-8 && abD < -1e-8) || (abC < -1e-8 && abD > 1e-8)) &&
        ((cdA > 1e-8 && cdB < -1e-8) || (cdA < -1e-8 && cdB > 1e-8))) return true
      if (onSegment(candidate.a, candidate.b, segment.a) ||
        onSegment(candidate.a, candidate.b, segment.b) ||
        onSegment(segment.a, segment.b, candidate.a) ||
        onSegment(segment.a, segment.b, candidate.b)) return true
    }
    active.push(segment)
  }
  return false
}

function simplifyClosedContour(points: Point[], tolerance = 1): Point[] {
  if (points.length <= 4) return points
  let currentTolerance = tolerance
  for (let attempt = 0; attempt < 7; attempt++) {
    let farthest = 1
    let farthestDistance = 0
    for (let index = 1; index < points.length; index++) {
      const dx = points[index][0] - points[0][0]
      const dy = points[index][1] - points[0][1]
      const distance = dx * dx + dy * dy
      if (distance > farthestDistance) {
        farthest = index
        farthestDistance = distance
      }
    }
    const firstPath = points.slice(0, farthest + 1)
    const secondPath = points.slice(farthest).concat(points.slice(0, 1))
    const first = simplifyOpenContour(firstPath, currentTolerance * currentTolerance)
    const second = simplifyOpenContour(secondPath, currentTolerance * currentTolerance)
    const simplified = first.slice(0, -1).concat(second.slice(0, -1))
    if (simplified.length >= 3 && !contourSelfIntersects(simplified)) return simplified
    currentTolerance /= 2
  }
  return points
}

function splitTouchingLoops(points: Point[]) {
  const pending = [points]
  const loops: Point[][] = []
  while (pending.length) {
    const current = pending.pop()!
    const seen = new Map<string, number>()
    let split = false
    for (let index = 0; index < current.length; index++) {
      const point = current[index]
      const key = `${point[0]},${point[1]}`
      const previous = seen.get(key)
      if (previous === undefined) {
        seen.set(key, index)
        continue
      }
      const first = current.slice(previous, index)
      const second = current.slice(index).concat(current.slice(0, previous))
      if (first.length >= 3) pending.push(first)
      if (second.length >= 3) pending.push(second)
      split = true
      break
    }
    if (!split) loops.push(current)
  }
  return loops
}

function bridgeDiagonalContacts(mask: Uint8Array, width: number, height: number) {
  const bridges: number[] = []
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const topLeft = mask[y * width + x] === 1
      const topRight = mask[y * width + x + 1] === 1
      const bottomLeft = mask[(y + 1) * width + x] === 1
      const bottomRight = mask[(y + 1) * width + x + 1] === 1
      if (topLeft && bottomRight && !topRight && !bottomLeft) {
        bridges.push(y * width + x + 1)
      } else if (topRight && bottomLeft && !topLeft && !bottomRight) {
        bridges.push(y * width + x)
      }
    }
  }
  for (const index of bridges) mask[index] = 1
}

function traceContours(mask: Uint8Array, width: number, height: number, simplifyTolerance = 1): Point[][] {
  type Edge = { start: number; end: number; direction: number; used: boolean }
  const edges: Edge[] = []
  const outgoing = new Map<number, number[]>()
  const key = (x: number, y: number) => y * (width + 1) + x
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const edge = { start: key(x1, y1), end: key(x2, y2), direction: 0, used: false }
    edge.direction = x2 > x1 ? 0 : y2 > y1 ? 1 : x2 < x1 ? 2 : 3
    const index = edges.push(edge) - 1
    const list = outgoing.get(edge.start) ?? []
    list.push(index)
    outgoing.set(edge.start, list)
  }
  const filled = (x: number, y: number) =>
    x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x] === 1

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!filled(x, y)) continue
      if (!filled(x, y - 1)) add(x, y, x + 1, y)
      if (!filled(x + 1, y)) add(x + 1, y, x + 1, y + 1)
      if (!filled(x, y + 1)) add(x + 1, y + 1, x, y + 1)
      if (!filled(x - 1, y)) add(x, y + 1, x, y)
    }
  }

  const contours: Point[][] = []
  for (let first = 0; first < edges.length; first++) {
    if (edges[first].used) continue
    const loop: Point[] = []
    let edgeIndex = first
    const start = edges[first].start
    let guard = edges.length + 1
    let closed = false
    while (guard-- > 0) {
      const edge = edges[edgeIndex]
      if (edge.used) {
        if (edge.start === start) closed = true
        break
      }
      edge.used = true
      loop.push([edge.start % (width + 1), Math.floor(edge.start / (width + 1))])
      if (edge.end === start) {
        closed = true
        break
      }
      const candidates = (outgoing.get(edge.end) ?? []).filter((candidate) => !edges[candidate].used)
      if (candidates.length === 0) break
      const turnRank = (candidate: number) => {
        const turn = (edges[candidate].direction - edge.direction + 4) % 4
        return turn === 1 ? 0 : turn === 0 ? 1 : turn === 3 ? 2 : 3
      }
      edgeIndex = candidates.sort((a, b) => turnRank(a) - turnRank(b))[0]
    }
    if (!closed || guard < 0) {
      throw new Error('The image outline contains an open boundary. Try adjusting the threshold or remove tiny diagonal details.')
    }
    if (loop.length < 3) continue

    for (const cycle of splitTouchingLoops(loop)) {
      const simplified = cycle.filter((point, index) => {
        const previous = cycle[(index + cycle.length - 1) % cycle.length]
        const next = cycle[(index + 1) % cycle.length]
        return (point[0] - previous[0]) * (next[1] - point[1]) !==
          (point[1] - previous[1]) * (next[0] - point[0])
      })
      const normalized = simplifyClosedContour(simplified, simplifyTolerance)
      if (normalized.length >= 3 && Math.abs(polygonArea(normalized)) >= MIN_CONTOUR_AREA) {
        contours.push(normalized)
      }
    }
  }
  return contours
}

export function extractContours(mask: Uint8Array, width: number, height: number, simplifyTolerance = 1): Point[][] {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    mask.length !== width * height) {
    throw new Error('The image mask has invalid dimensions.')
  }
  const connectedMask = mask.slice()
  bridgeDiagonalContacts(connectedMask, width, height)
  return traceContours(connectedMask, width, height, simplifyTolerance)
}

export function filterSmallContours(contours: Point[][], cleanupLevel: number): Point[][] {
  const minimumArea = MIN_CONTOUR_AREA + cleanupLevel * cleanupLevel * 3
  return contours.filter((contour) => Math.abs(polygonArea(contour)) >= minimumArea)
}

function isValidCropRegion(region: CropRegion) {
  return Number.isFinite(region.x) && Number.isFinite(region.y) &&
    Number.isFinite(region.width) && Number.isFinite(region.height) &&
    region.x >= 0 && region.y >= 0 && region.width >= 0.04 && region.height >= 0.04 &&
    region.x + region.width <= 1.000001 && region.y + region.height <= 1.000001
}

function getCropLayout(sourceWidth: number, sourceHeight: number, settings: ImageSettings) {
  const region = settings.cropRegion ?? { x: 0, y: 0, width: 1, height: 1 }
  if (!isValidCropRegion(region)) {
    throw new PipelineError(
      'image-crop',
      'INVALID_CROP_REGION',
      'The crop selection is invalid. Reset the crop or select a larger area.',
      `Invalid normalized crop region: ${JSON.stringify(region)}`,
    )
  }
  const regionLeft = Math.floor(sourceWidth * region.x)
  const regionTop = Math.floor(sourceHeight * region.y)
  const regionRight = Math.min(sourceWidth, Math.ceil(sourceWidth * (region.x + region.width)))
  const regionBottom = Math.min(sourceHeight, Math.ceil(sourceHeight * (region.y + region.height)))
  const regionWidth = Math.max(1, regionRight - regionLeft)
  const regionHeight = Math.max(1, regionBottom - regionTop)
  const insetX = Math.floor(regionWidth * settings.crop / 100)
  const insetY = Math.floor(regionHeight * settings.crop / 100)
  return {
    left: regionLeft + insetX,
    top: regionTop + insetY,
    width: Math.max(1, regionWidth - insetX * 2),
    height: Math.max(1, regionHeight - insetY * 2),
  }
}

export function readCroppedImageData(imageUrl: string, settings: ImageSettings): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
        const sourceWidth = Math.max(1, Math.round(image.naturalWidth * scale))
        const sourceHeight = Math.max(1, Math.round(image.naturalHeight * scale))
        const crop = getCropLayout(sourceWidth, sourceHeight, settings)
        const canvas = document.createElement('canvas')
        canvas.width = crop.width
        canvas.height = crop.height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('A 2D context was unavailable for AI image preparation.')
        context.drawImage(
          image,
          crop.left / scale,
          crop.top / scale,
          crop.width / scale,
          crop.height / scale,
          0,
          0,
          crop.width,
          crop.height,
        )
        resolve(context.getImageData(0, 0, crop.width, crop.height))
      } catch (error) {
        reject(wrapPipelineError(
          'image-canvas',
          error,
          'The selected crop could not be prepared for AI segmentation. Reset the crop or choose another image.',
          'AI_IMAGE_PREPARATION_FAILED',
        ))
      }
    }
    image.onerror = () => reject(new PipelineError(
      'image-decode',
      'IMAGE_DECODE_FAILED',
      'The selected image could not be opened for AI segmentation. Try re-saving it as PNG, JPG, or WebP.',
      'The browser image decoder fired its error event while preparing the AI input.',
    ))
    image.src = imageUrl
  })
}

function createProcessedImage(
  mask: Uint8Array,
  width: number,
  height: number,
  cleanupLevel: number,
  baseCanvas: HTMLCanvasElement | null,
  aiSeed: boolean,
): ProcessedImage {
  const errorStage = aiSeed ? 'ai-seed-generation' : 'contour-tracing'
  let contours: Point[][]
  try {
    contours = filterSmallContours(
      extractContours(mask, width, height, 1 + cleanupLevel * 0.15),
      cleanupLevel,
    )
  } catch (error) {
    throw wrapPipelineError(
      errorStage,
      error,
      aiSeed
        ? 'The AI mask could not be converted into closed printable outlines. Try another crop or lower noise cleanup.'
        : 'The image outline could not be traced into closed shapes. Adjust threshold or simplify the image.',
      aiSeed ? 'AI_CONTOUR_TRACE_FAILED' : 'CONTOUR_TRACE_FAILED',
    )
  }
  const largestOuter = contours.some((contour) => polygonArea(contour) > 0)
  if (!largestOuter) {
    throw new PipelineError(
      aiSeed ? 'ai-seed-generation' : 'threshold-mask',
      aiSeed ? 'AI_MASK_HAS_NO_OUTLINE' : 'NO_USABLE_SILHOUETTE',
      aiSeed
        ? 'AI segmentation did not produce a usable foreground. Try a tighter crop or use threshold mode.'
        : 'No usable silhouette was found. Adjust threshold, foreground, or crop and try again.',
      `Prepared mask produced ${contours.length} contours and no outer boundary.`,
    )
  }

  try {
    const preview = document.createElement('canvas')
    preview.width = width
    preview.height = height
    const previewContext = preview.getContext('2d')
    if (!previewContext) throw new Error('A 2D context was unavailable for the outline preview.')
    if (baseCanvas) {
      previewContext.drawImage(baseCanvas, 0, 0)
    } else {
      const pixels = previewContext.createImageData(width, height)
      for (let index = 0; index < mask.length; index++) {
        const value = mask[index] === 1 ? 255 : 8
        const offset = index * 4
        pixels.data[offset] = value
        pixels.data[offset + 1] = value
        pixels.data[offset + 2] = value
        pixels.data[offset + 3] = 255
      }
      previewContext.putImageData(pixels, 0, 0)
    }
    const texturePreviewUrl = baseCanvas ? preview.toDataURL('image/png') : undefined
    previewContext.strokeStyle = '#55d6c2'
    previewContext.lineWidth = Math.max(1, Math.min(width, height) / 180)
    for (const contour of contours) {
      previewContext.beginPath()
      contour.forEach(([x, y], index) => {
        if (index === 0) previewContext.moveTo(x, y)
        else previewContext.lineTo(x, y)
      })
      previewContext.closePath()
      previewContext.stroke()
    }
    const previewUrl = preview.toDataURL('image/png')

    const maskPreview = document.createElement('canvas')
    maskPreview.width = width
    maskPreview.height = height
    const maskContext = maskPreview.getContext('2d')
    if (!maskContext) throw new Error('A 2D context was unavailable for the prepared silhouette preview.')
    maskContext.fillStyle = '#08090d'
    maskContext.fillRect(0, 0, width, height)
    maskContext.fillStyle = '#ffffff'
    maskContext.beginPath()
    for (const contour of contours) {
      contour.forEach(([x, y], index) => {
        if (index === 0) maskContext.moveTo(x, y)
        else maskContext.lineTo(x, y)
      })
      maskContext.closePath()
    }
    maskContext.fill('evenodd')
    const maskPreviewUrl = maskPreview.toDataURL('image/png')
    return { previewUrl, maskPreviewUrl, texturePreviewUrl, contours, width, height }
  } catch (error) {
    throw wrapPipelineError(
      'outline-preview',
      error,
      'The outline was extracted, but its preview could not be drawn. Try a smaller image or another browser.',
      'OUTLINE_PREVIEW_FAILED',
    )
  }
}

export function processImage(imageUrl: string, settings: ImageSettings): Promise<ProcessedImage> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
        const sourceWidth = Math.max(1, Math.round(image.naturalWidth * scale))
        const sourceHeight = Math.max(1, Math.round(image.naturalHeight * scale))
        const crop = getCropLayout(sourceWidth, sourceHeight, settings)
        const { width, height } = crop
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) {
          throw new PipelineError(
            'image-canvas',
            'CANVAS_CONTEXT_UNAVAILABLE',
            'Your browser could not start image processing. Try a current browser with hardware acceleration enabled.',
            'A 2D context was unavailable for the image-processing canvas.',
          )
        }

        let pixels: ImageData
        try {
          context.drawImage(
            image,
            crop.left / scale,
            crop.top / scale,
            width / scale,
            height / scale,
            0,
            0,
            width,
            height,
          )
          pixels = context.getImageData(0, 0, width, height)
        } catch (error) {
          throw wrapPipelineError(
            'image-canvas',
            error,
            'The browser could not read pixels from this image. Try re-saving it as PNG, JPG, or WebP.',
            'CANVAS_PIXEL_READ_FAILED',
          )
        }
        const border: number[] = []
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
        for (let x = 0; x < width; x++) {
          border.push(luminance(x * 4), luminance(((height - 1) * width + x) * 4))
        }
        for (let y = 1; y < height - 1; y++) {
          border.push(luminance(y * width * 4), luminance((y * width + width - 1) * 4))
        }
        const borderIsBright = border.reduce((sum, value) => sum + value, 0) / border.length >= settings.threshold
        const darkObject = settings.polarity === 'dark' || (settings.polarity === 'auto' && borderIsBright)
        const mask = new Uint8Array(width * height)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const index = (y * width + x) * 4
            let foreground = darkObject
              ? luminance(index) < settings.threshold
              : luminance(index) >= settings.threshold
            if (settings.invert) foreground = !foreground
            mask[y * width + x] = foreground ? 1 : 0
          }
        }

        try {
          const cleanupLevel = settings.cleanup ?? 3
          if (!Number.isInteger(cleanupLevel) || cleanupLevel < 0 || cleanupLevel > 10) {
            throw new Error('Noise cleanup level must be an integer from 0 to 10.')
          }
          resolve(createProcessedImage(mask, width, height, cleanupLevel, canvas, false))
        } catch (error) {
          throw wrapPipelineError(
            'contour-tracing',
            error,
            'The image outline could not be prepared for geometry. Adjust threshold or simplify the image.',
            'CONTOUR_TRACE_FAILED',
          )
        }
      } catch (error) {
        reject(wrapPipelineError(
          'image-canvas',
          error,
          'Image processing could not be completed. Try a different image or adjust its settings.',
          'IMAGE_PROCESSING_FAILED',
        ))
      }
    }
    image.onerror = () => reject(new PipelineError(
      'image-decode',
      'IMAGE_DECODE_FAILED',
      'The selected image could not be opened. Try re-saving it as PNG, JPG, or WebP.',
      'The browser image decoder fired its error event.',
    ))
    try {
      image.src = imageUrl
    } catch (error) {
      reject(wrapPipelineError(
        'image-decode',
        error,
        'The selected image could not be opened. Try re-saving it as PNG, JPG, or WebP.',
        'IMAGE_SOURCE_ASSIGNMENT_FAILED',
      ))
    }
  })
}

export function processSegmentationMask(
  alphaMask: Uint8Array,
  width: number,
  height: number,
  settings: ImageSettings,
): ProcessedImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    alphaMask.length !== width * height) {
    throw new PipelineError(
      'ai-seed-generation',
      'INVALID_AI_MASK',
      'AI segmentation returned an invalid mask. Run segmentation again or use threshold mode.',
      `AI mask dimensions ${width}x${height} do not match ${alphaMask.length} pixels.`,
    )
  }

  // Apply contrast stretching and normalization preprocessing before thresholding
  const stretchedMask = stretchContrast(alphaMask, width, height, settings)

  const cleanupLevel = settings.cleanup ?? 3
  if (!Number.isInteger(cleanupLevel) || cleanupLevel < 0 || cleanupLevel > 10) {
    throw new PipelineError(
      'ai-seed-generation',
      'INVALID_CLEANUP_LEVEL',
      'Noise cleanup must be set between 0 and 10 before building the AI seed image.',
      `Received cleanup level ${cleanupLevel}.`,
    )
  }
  if (!Number.isInteger(settings.threshold) || settings.threshold < 0 || settings.threshold > 255) {
    throw new PipelineError(
      'ai-seed-generation',
      'INVALID_AI_MASK_CUTOFF',
      'The AI mask cutoff must be an integer between 0 and 255.',
      `Received AI mask cutoff ${settings.threshold}.`,
    )
  }

  const mask = new Uint8Array(stretchedMask.length)
  let foregroundCount = 0
  for (let index = 0; index < stretchedMask.length; index++) {
    const selected = stretchedMask[index] >= settings.threshold
    const foreground = settings.invert ? !selected : selected
    mask[index] = foreground ? 1 : 0
    if (foreground) foregroundCount++
  }
  if (foregroundCount === 0 || foregroundCount === mask.length) {
    throw new PipelineError(
      'ai-seed-generation',
      'AI_MASK_THRESHOLD_EMPTY',
      'The mask cutoff removed the entire foreground or background. Adjust the mask cutoff and try again.',
      `AI mask cutoff ${settings.threshold} produced ${foregroundCount} foreground pixels of ${mask.length}.`,
    )
  }
  return createProcessedImage(mask, width, height, cleanupLevel, null, true)
}

export function getContourBounds(contours: Point[][]) {
  const bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  }
  for (const contour of contours) {
    for (const [x, y] of contour) {
      bounds.minX = Math.min(bounds.minX, x)
      bounds.maxX = Math.max(bounds.maxX, x)
      bounds.minY = Math.min(bounds.minY, y)
      bounds.maxY = Math.max(bounds.maxY, y)
    }
  }
  return bounds
}

