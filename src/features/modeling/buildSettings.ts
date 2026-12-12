import type { Dimensions } from '../../shared/types'

export type LengthUnit = 'mm' | 'cm'

export function unitToMillimeters(unit: LengthUnit) {
  return unit === 'cm' ? 10 : 1
}

export function dimensionsToMillimeters(dimensions: Dimensions, unit: LengthUnit): Dimensions {
  const factor = unitToMillimeters(unit)
  return {
    length: dimensions.length * factor,
    width: dimensions.width * factor,
    height: dimensions.height * factor,
  }
}

export function dimensionsFromMillimeters(dimensions: Dimensions, unit: LengthUnit): Dimensions {
  const factor = unitToMillimeters(unit)
  return {
    length: dimensions.length / factor,
    width: dimensions.width / factor,
    height: dimensions.height / factor,
  }
}

export function scaleDimensions(dimensionsMm: Dimensions, scalePercent: number): Dimensions {
  const factor = scalePercent / 100
  return {
    length: dimensionsMm.length * factor,
    width: dimensionsMm.width * factor,
    height: dimensionsMm.height * factor,
  }
}

export function updateDimensionWithAspectRatio(
  dimensionsMm: Dimensions,
  key: keyof Dimensions,
  valueMm: number,
  sourceWidth: number,
  sourceHeight: number,
): Dimensions {
  const updated = { ...dimensionsMm, [key]: valueMm }
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 || sourceHeight <= 0 || (key !== 'length' && key !== 'width')) {
    return updated
  }
  const sourceRatio = sourceWidth / sourceHeight
  if (key === 'length') updated.width = valueMm / sourceRatio
  else updated.length = valueMm * sourceRatio
  return updated
}
