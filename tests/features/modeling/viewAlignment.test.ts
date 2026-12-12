import { describe, expect, it } from 'vitest'
import {
  createDefaultViewCalibration,
  getViewAlignmentStatus,
  getViewAxes,
  mapViewFrameBounds,
  mapViewPointToModel,
} from '../../../src/features/modeling/viewAlignment'
import type { ViewAlignmentInput } from '../../../src/features/modeling/viewAlignment'

function view(role: ViewAlignmentInput['role'], scale: number | null = 0.5): ViewAlignmentInput {
  return {
    role,
    imageWidth: 200,
    imageHeight: 100,
    calibration: { ...createDefaultViewCalibration(), millimetersPerPixel: scale },
  }
}

describe('orthographic view calibration', () => {
  it('maps every role to canonical axes and accounts for downward image Y', () => {
    expect(mapViewPointToModel(view('front'), 120, 40)).toEqual({ x: 10, y: 0, z: 5 })
    expect(mapViewPointToModel(view('right'), 120, 40)).toEqual({ x: 0, y: 10, z: 5 })
    expect(mapViewPointToModel(view('back'), 120, 40)).toEqual({ x: -10, y: 0, z: 5 })
    expect(mapViewPointToModel(view('left'), 120, 40)).toEqual({ x: 0, y: -10, z: 5 })
    expect(mapViewPointToModel(view('top'), 120, 40)).toEqual({ x: 10, y: 5, z: 0 })
    expect(getViewAxes('front', true).horizontalDirection).toBe(-1)
  })

  it('maps calibrated image frames to canonical model coordinate bounds', () => {
    const front = view('front')
    front.calibration.originX = 0.25
    front.calibration.originY = 0.75
    expect(mapViewFrameBounds(front)).toEqual({
      horizontalAxis: 'X',
      verticalAxis: 'Z',
      horizontalMin: -25,
      horizontalMax: 75,
      verticalMin: -12.5,
      verticalMax: 37.5,
    })
  })

  it('reports missing calibration and incompatible reference scales', () => {
    expect(getViewAlignmentStatus([view('front', null)]).state).toBe('needs-calibration')
    expect(getViewAlignmentStatus([view('front', 0.5), view('right', 0.6)]).state)
      .toBe('scale-mismatch')
    expect(getViewAlignmentStatus([view('front', 0.5), view('right', 0.5002)]).state)
      .toBe('aligned')
  })

  it('rejects invalid origin and image metadata when mapping a point', () => {
    const invalid = view('front')
    invalid.calibration.originX = 1.1
    expect(() => mapViewPointToModel(invalid, 10, 10)).toThrow(/origin between 0% and 100%/)
    invalid.calibration.originX = 0.5
    invalid.imageWidth = null
    expect(() => mapViewPointToModel(invalid, 10, 10)).toThrow(/no valid image dimensions/)
    invalid.imageWidth = 200
    invalid.imageValid = false
    expect(getViewAlignmentStatus([invalid]).message).toMatch(/replace the image/i)
    expect(() => mapViewPointToModel(invalid, 10, 10)).toThrow(/could not be decoded/i)
    invalid.imageValid = true
    expect(() => mapViewPointToModel(invalid, Number.NaN, 10)).toThrow(/finite pixel coordinates/i)
  })
})
