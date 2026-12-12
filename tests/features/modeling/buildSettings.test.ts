import { describe, expect, it } from 'vitest'
import {
  dimensionsFromMillimeters,
  dimensionsToMillimeters,
  scaleDimensions,
  updateDimensionWithAspectRatio,
} from '../../../src/features/modeling/buildSettings'

describe('build dimension calculations', () => {
  it('keeps canonical millimeter dimensions unchanged through unit display changes', () => {
    const dimensionsMm = { length: 123.456, width: 78.9, height: 12.34 }
    const displayedUnits = ['cm', 'mm', 'cm', 'mm', 'cm']
    for (let index = 0; index < 100; index++) {
      const unit = displayedUnits[index % displayedUnits.length] as 'mm' | 'cm'
      const displayed = dimensionsFromMillimeters(dimensionsMm, unit)
      expect(dimensionsToMillimeters(displayed, unit).length).toBeCloseTo(dimensionsMm.length, 12)
      expect(dimensionsToMillimeters(displayed, unit).width).toBeCloseTo(dimensionsMm.width, 12)
      expect(dimensionsToMillimeters(displayed, unit).height).toBeCloseTo(dimensionsMm.height, 12)
    }

    expect(dimensionsMm).toEqual({ length: 123.456, width: 78.9, height: 12.34 })
  })

  it('updates either linked dimension from source bounds without rounding', () => {
    const updated = updateDimensionWithAspectRatio(
      { length: 80, width: 60, height: 20 },
      'length',
      101.25,
      120,
      80,
    )
    expect(updated).toEqual({ length: 101.25, width: 67.5, height: 20 })
    expect(updateDimensionWithAspectRatio(
      { length: 80, width: 60, height: 20 },
      'width',
      45,
      120,
      80,
    )).toEqual({ length: 67.5, width: 45, height: 20 })
  })

  it('applies scale once to canonical millimeter dimensions', () => {
    expect(scaleDimensions({ length: 101.25, width: 67.5, height: 20 }, 125))
      .toEqual({ length: 126.5625, width: 84.375, height: 25 })
  })
})
