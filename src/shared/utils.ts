/**
 * Type guards and runtime validation for 2STL_System
 *
 * Provides comprehensive type checking and validation for all interfaces
 * and form inputs across the application.
 */

/**
 * Type guard for Point tuple [number, number]
 * Normalized coordinates are 0-1 range (from CropRegion), raw coordinates are pixel-based
 */
export function isPoint(value: unknown): value is Point {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number'
  )
}

/**
 * Type guard for CropRegion interface
 * Validates normalized coordinates (0-1 range) relative to image dimensions
 */
export function isCropRegion(value: unknown): value is CropRegion {
  if (!value || typeof value !== 'object') return false

  const region = value as Record<string, unknown>
  return (
    typeof region.x === 'number' &&
    typeof region.y === 'number' &&
    typeof region.width === 'number' &&
    typeof region.height === 'number' &&
    region.width > 0 &&
    region.height > 0 &&
    region.x >= 0 &&
    region.y >= 0
  )
}

/**
 * Validate crop region against image dimensions (normalized 0-1 coords)
 */
export function validateCropRegionAgainstDimensions(
  region: CropRegion,
  imageWidth: number,
  imageHeight: number
): { valid: boolean; error?: string } {
  if (region.x < 0 || region.y < 0) {
    return { valid: false, error: 'Crop region coordinates cannot be negative' }
  }

  if (region.x + region.width > 1.0) {
    return { valid: false, error: `Crop region exceeds image width: x+width (${region.x + region.width}) > 1.0` }
  }

  if (region.y + region.height > 1.0) {
    return { valid: false, error: `Crop region exceeds image height: y+height (${region.y + region.height}) > 1.0` }
  }

  if (region.width <= 0 || region.height <= 0) {
    return { valid: false, error: 'Crop region must have positive width and height' }
  }

  return { valid: true }
}

/**
 * Type guard for ProcessedImage interface
 */
export function isProcessedImage(value: unknown): value is ProcessedImage {
  if (!value || typeof value !== 'object') return false

  const img = value as Record<string, unknown>
  return (
    typeof img.previewUrl === 'string' &&
    typeof img.maskPreviewUrl === 'string' &&
    (img.texturePreviewUrl === undefined || typeof img.texturePreviewUrl === 'string') &&
    Array.isArray(img.contours) &&
    img.contours.every(contour => contour.every(isPoint)) &&
    typeof img.width === 'number' &&
    img.width > 0 &&
    typeof img.height === 'number' &&
    img.height > 0
  )
}

/**
 * Type guard for Dimensions interface
 */
export function isDimensions(value: unknown): value is Dimensions {
  if (!value || typeof value !== 'object') return false

  const dims = value as Record<string, unknown>
  return (
    typeof dims.length === 'number' &&
    dims.length > 0 &&
    typeof dims.width === 'number' &&
    dims.width > 0 &&
    typeof dims.height === 'number' &&
    dims.height > 0
  )
}

/**
 * Type guard for BuilderMode string literal
 */
export function isBuilderMode(value: unknown): value is BuilderMode {
  return typeof value === 'string' && (value === 'silhouette' || value === 'multi-view')
}

/**
 * Type guard for ProfileSettings interface
 */
export function isProfileSettings(value: unknown): value is ProfileSettings {
  if (!value || typeof value !== 'object') return false

  const settings = value as Record<string, unknown>
  return (
    typeof settings.rounding === 'number' &&
    settings.rounding >= 0 &&
    settings.rounding <= 1 &&
    typeof settings.taper === 'number' &&
    settings.taper >= 0 &&
    settings.taper <= 1
  )
}

/**
 * Type guard for ImageSettings interface
 */
export function isImageSettings(value: unknown): value is ImageSettings {
  if (!value || typeof value !== 'object') return false

  const settings = value as Record<string, unknown>
  return (
    typeof settings.brightness === 'number' &&
    settings.brightness >= 0 &&
    settings.brightness <= 1 &&
    typeof settings.contrast === 'number' &&
    settings.contrast >= 0 &&
    settings.contrast <= 1 &&
    typeof settings.threshold === 'number' &&
    settings.threshold >= 0 &&
    settings.threshold <= 1 &&
    typeof settings.polarity === 'string' &&
    (settings.polarity === 'auto' || settings.polarity === 'dark' || settings.polarity === 'light') &&
    typeof settings.invert === 'boolean' &&
    typeof settings.crop === 'number' &&
    settings.crop >= 0 &&
    settings.crop <= 1 &&
    (settings.cleanup === undefined || (typeof settings.cleanup === 'number' && settings.cleanup >= 0))
  )
}

/**
 * Type guard for Project interface
 */
export function isProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false

  const project = value as Record<string, unknown>
  return (
    typeof project.id === 'string' &&
    project.id.length > 0 &&
    typeof project.name === 'string' &&
    project.name.length > 0 &&
    typeof project.imageUrl === 'string' &&
    project.imageUrl.length > 0 &&
    isDimensions(project.dimensions) &&
    (project.units === 'mm' || project.units === 'cm') &&
    typeof project.scale === 'number' &&
    project.scale > 0 &&
    project.units && // redundant but explicit
    typeof project.maintainAspect === 'boolean' &&
    (project.builderMode === undefined || isBuilderMode(project.builderMode)) &&
    (project.profileSettings === undefined || isProfileSettings(project.profileSettings)) &&
    isImageSettings(project.imageSettings) &&
    typeof project.updatedAt === 'number'
  )
}

/**
 * Validation: Image file constraints
 */
export function validateImageFile(file: File): { valid: boolean; error?: string } {
  const MAX_SIZE = 15 * 1024 * 1024 // 15 MB
  const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

  if (file.size > MAX_SIZE) {
    return { valid: false, error: `File size ${(file.size / 1024 / 1024).toFixed(1)}MB exceeds maximum 15MB` }
  }

  if (!ACCEPTED_TYPES.includes(file.type)) {
    return { valid: false, error: `Unsupported file type: ${file.type}. Accepted: png, jpeg, webp` }
  }

  if (file.size === 0) {
    return { valid: false, error: 'File is empty' }
  }

  return { valid: true }
}

/**
 * Validation: Crop region constraints
 */
export function validateCropRegion(region: CropRegion, imageWidth: number, imageHeight: number): { valid: boolean; error?: string } {
  if (region.x < 0 || region.y < 0) {
    return { valid: false, error: 'Crop region coordinates cannot be negative' }
  }

  if (region.x + region.width > imageWidth) {
    return { valid: false, error: `Crop region exceeds image width: ${region.x + region.width} > ${imageWidth}` }
  }

  if (region.y + region.height > imageHeight) {
    return { valid: false, error: `Crop region exceeds image height: ${region.y + region.height} > ${imageHeight}` }
  }

  if (region.width <= 0 || region.height <= 0) {
    return { valid: false, error: 'Crop region must have positive width and height' }
  }

  return { valid: true }
}

/**
 * Validation: Image settings constraints
 */
export function validateImageSettings(settings: ImageSettings, imageWidth: number, imageHeight: number): { valid: boolean; error?: string } {
  if (settings.cropRegion) {
    const cropValid = validateCropRegion(settings.cropRegion, imageWidth, imageHeight)
    if (!cropValid.valid) return cropValid
  }

  if (settings.threshold < 0 || settings.threshold > 1) {
    return { valid: false, error: 'Threshold must be between 0 and 1' }
  }

  if (settings.brightness < 0 || settings.brightness > 1) {
    return { valid: false, error: 'Brightness must be between 0 and 1' }
  }

  if (settings.contrast < 0 || settings.contrast > 1) {
    return { valid: false, error: 'Contrast must be between 0 and 1' }
  }

  return { valid: true }
}

/**
 * Validation: Dimensions constraints
 */
export function validateDimensions(dimensions: Dimensions, units: 'mm' | 'cm'): { valid: boolean; error?: string } {
  if (dimensions.length <= 0 || dimensions.width <= 0 || dimensions.height <= 0) {
    return { valid: false, error: 'All dimensions must be positive numbers' }
  }

  if (units !== 'mm' && units !== 'cm') {
    return { valid: false, error: 'Units must be "mm" or "cm"' }
  }

  return { valid: true }
}

/**
 * Validation: Scale percentage
 */
export function validateScale(scale: number): { valid: boolean; error?: string } {
  if (typeof scale !== 'number' || isNaN(scale)) {
    return { valid: false, error: 'Scale must be a valid number' }
  }

  if (scale <= 0 || scale > 1000) {
    return { valid: false, error: 'Scale must be between 0 and 1000 percent' }
  }

  return { valid: true }
}

/**
 * Validation: Maintain aspect ratio (boolean)
 */
export function validateMaintainAspect(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

/**
 * Validation: Build preset (for API/job submission)
 */
export function isPreset(value: unknown): value is 'game_asset' | '3d_print' | 'game_asset' | '3d_print' {
  return typeof value === 'string' && (value === 'game_asset' || value === '3d_print')
}

/**
 * Safe filename normalization (from storage.ts patterns)
 */
export function safeFileName(fileName: string): string {
  const leaf = fileName.normalize('NFKC').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  const extension = leaf.slice(-4).toLowerCase()
  if (!leaf || leaf === '.' || leaf === '..') return 'untitled'
  if (['.png', '.jpg', '.jpeg', '.webp', '.glb'].includes(extension)) return leaf
  return `${leaf}.png`
}

/**
 * Expiry validation for presigned URLs
 */
export function validateExpiry(expiresIn: number): { valid: boolean; error?: string } {
  if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 3600) {
    return { valid: false, error: 'Presigned URL expiry must be between 60 and 3600 seconds' }
  }
  return { valid: true }
}