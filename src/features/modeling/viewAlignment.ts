export type OrthographicViewRole = 'front' | 'right' | 'back' | 'left' | 'top'

export interface ViewCalibration {
  millimetersPerPixel: number | null
  originX: number
  originY: number
  mirrored: boolean
}

export interface ViewAlignmentInput {
  role: OrthographicViewRole
  imageWidth: number | null
  imageHeight: number | null
  imageValid?: boolean
  calibration: ViewCalibration
}

export interface ViewAxes {
  horizontal: 'X' | 'Y'
  horizontalDirection: 1 | -1
  vertical: 'Y' | 'Z'
}

export interface MappedViewFrame {
  horizontalAxis: ViewAxes['horizontal']
  verticalAxis: ViewAxes['vertical']
  horizontalMin: number
  horizontalMax: number
  verticalMin: number
  verticalMax: number
}

export interface ViewAlignmentStatus {
  state: 'empty' | 'needs-calibration' | 'scale-mismatch' | 'aligned'
  message: string
}

const SCALE_TOLERANCE = 0.001

export function createDefaultViewCalibration(): ViewCalibration {
  return {
    millimetersPerPixel: null,
    originX: 0.5,
    originY: 0.5,
    mirrored: false,
  }
}

export function getViewAxes(role: OrthographicViewRole, mirrored = false): ViewAxes {
  const roleAxes: Record<OrthographicViewRole, ViewAxes> = {
    front: { horizontal: 'X', horizontalDirection: 1, vertical: 'Z' },
    right: { horizontal: 'Y', horizontalDirection: 1, vertical: 'Z' },
    back: { horizontal: 'X', horizontalDirection: -1, vertical: 'Z' },
    left: { horizontal: 'Y', horizontalDirection: -1, vertical: 'Z' },
    top: { horizontal: 'X', horizontalDirection: 1, vertical: 'Y' },
  }
  const axes = roleAxes[role]
  return {
    ...axes,
    horizontalDirection: mirrored ? -axes.horizontalDirection as 1 | -1 : axes.horizontalDirection,
  }
}

export function mapViewPointToModel(
  input: ViewAlignmentInput,
  pixelX: number,
  pixelY: number,
): { x: number; y: number; z: number } {
  const { calibration, imageWidth, imageHeight, role } = input
  const scale = calibration.millimetersPerPixel
  if (!Number.isFinite(pixelX) || !Number.isFinite(pixelY)) {
    throw new Error(`The ${role} reference needs finite pixel coordinates for alignment.`)
  }
  if (input.imageValid === false) {
    throw new Error(`The ${role} reference image could not be decoded; replace it before alignment.`)
  }
  if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight) ||
    (imageWidth ?? 0) <= 0 || (imageHeight ?? 0) <= 0) {
    throw new Error(`The ${role} reference has no valid image dimensions for alignment.`)
  }
  if (!Number.isFinite(scale) || (scale ?? 0) <= 0 ||
    !Number.isFinite(calibration.originX) || calibration.originX < 0 || calibration.originX > 1 ||
    !Number.isFinite(calibration.originY) || calibration.originY < 0 || calibration.originY > 1) {
    throw new Error(`The ${role} reference needs a positive mm-per-pixel scale and an origin between 0% and 100%.`)
  }

  const axes = getViewAxes(role, calibration.mirrored)
  const horizontal = (pixelX - calibration.originX * imageWidth!) * scale! * axes.horizontalDirection
  const vertical = (calibration.originY * imageHeight! - pixelY) * scale!
  const result = { x: 0, y: 0, z: 0 }
  result[axes.horizontal.toLowerCase() as 'x' | 'y'] = horizontal
  result[axes.vertical.toLowerCase() as 'y' | 'z'] = vertical
  return result
}

export function mapViewFrameBounds(input: ViewAlignmentInput): MappedViewFrame {
  const width = input.imageWidth
  const height = input.imageHeight
  if (!Number.isFinite(width) || !Number.isFinite(height) || (width ?? 0) <= 0 || (height ?? 0) <= 0) {
    throw new Error(`The ${input.role} reference has no valid image dimensions for alignment.`)
  }
  const corners = [
    mapViewPointToModel(input, 0, 0),
    mapViewPointToModel(input, width!, 0),
    mapViewPointToModel(input, 0, height!),
    mapViewPointToModel(input, width!, height!),
  ]
  const axes = getViewAxes(input.role, input.calibration.mirrored)
  const horizontalKey = axes.horizontal.toLowerCase() as 'x' | 'y'
  const verticalKey = axes.vertical.toLowerCase() as 'y' | 'z'
  const horizontal = corners.map((point) => point[horizontalKey])
  const vertical = corners.map((point) => point[verticalKey])
  return {
    horizontalAxis: axes.horizontal,
    verticalAxis: axes.vertical,
    horizontalMin: Math.min(...horizontal),
    horizontalMax: Math.max(...horizontal),
    verticalMin: Math.min(...vertical),
    verticalMax: Math.max(...vertical),
  }
}

export function getViewAlignmentStatus(views: ViewAlignmentInput[]): ViewAlignmentStatus {
  if (!views.length) return { state: 'empty', message: 'No orthographic references are available to align.' }

  const failedImages = views.filter(({ imageValid }) => imageValid === false)
  if (failedImages.length) {
    const roles = failedImages.map(({ role }) => role).join(', ')
    return {
      state: 'needs-calibration',
      message: `Replace the image that could not be decoded for: ${roles}.`,
    }
  }

  const incomplete = views.filter(({ imageWidth, imageHeight, calibration }) =>
    !Number.isFinite(imageWidth) || (imageWidth ?? 0) <= 0 ||
    !Number.isFinite(imageHeight) || (imageHeight ?? 0) <= 0 ||
    !Number.isFinite(calibration.millimetersPerPixel) || (calibration.millimetersPerPixel ?? 0) <= 0 ||
    !Number.isFinite(calibration.originX) || calibration.originX < 0 || calibration.originX > 1 ||
    !Number.isFinite(calibration.originY) || calibration.originY < 0 || calibration.originY > 1)
  if (incomplete.length) {
    const roles = incomplete.map(({ role }) => role).join(', ')
    return {
      state: 'needs-calibration',
      message: `Set a valid image size, mm-per-pixel scale, and in-frame origin for: ${roles}.`,
    }
  }

  if (views.length < 2) {
    return {
      state: 'needs-calibration',
      message: 'This reference is calibrated. Add and calibrate another view to compare their shared scale.',
    }
  }

  const scales = views.map(({ calibration }) => calibration.millimetersPerPixel!)
  const minimum = Math.min(...scales)
  const maximum = Math.max(...scales)
  if ((maximum - minimum) / maximum > SCALE_TOLERANCE) {
    return {
      state: 'scale-mismatch',
      message: 'Reference scales differ by more than 0.1%. Update mm-per-pixel so the orthographic views use one scale.',
    }
  }
  return {
    state: 'aligned',
    message: `${views.length} references share a scale and map their selected origins and role axes into the canonical X/Y/Z frame. References are not fused into geometry.`,
  }
}
