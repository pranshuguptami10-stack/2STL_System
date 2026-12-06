import { describe, expect, it } from 'vitest'
import { extractContours, filterSmallContours, processSegmentationMask } from '../../../src/features/image-processing/imageProcessing'
import { generateModel } from '../../../src/features/modeling/geometry'

function rectangleMask(width: number, height: number, left: number, top: number, right: number, bottom: number) {
  const mask = new Uint8Array(width * height)
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) mask[y * width + x] = 1
  }
  return mask
}

function signedArea(points: Array<[number, number]>) {
  return points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length]
    return area + point[0] * next[1] - next[0] * point[1]
  }, 0) / 2
}

function polygonMask(width: number, height: number, polygon: Array<[number, number]>) {
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let inside = false
      for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const [x1, y1] = polygon[index]
        const [x2, y2] = polygon[previous]
        if ((y1 > y + 0.5) !== (y2 > y + 0.5) &&
          x + 0.5 < ((x2 - x1) * (y + 0.5 - y1)) / (y2 - y1) + x1) inside = !inside
      }
      if (inside) mask[y * width + x] = 1
    }
  }
  return mask
}

describe('binary image contour extraction', () => {
  it('rejects invalid AI confidence mask dimensions and empty threshold results', () => {
    const settings = {
      brightness: 0,
      contrast: 0,
      threshold: 142,
      polarity: 'auto' as const,
      invert: false,
      crop: 0,
      cleanup: 3,
    }

    expect(() => processSegmentationMask(new Uint8Array(4), 3, 3, settings))
      .toThrow(/mask dimensions/i)
    expect(() => processSegmentationMask(new Uint8Array(16), 4, 4, settings))
      .toThrow(/produced 0 foreground pixels/i)
  })

  it('removes small contour islands at the selected cleanup level but preserves substantial holes', () => {
    const outer = [[0, 0], [40, 0], [40, 40], [0, 40]] as Array<[number, number]>
    const hole = [[10, 10], [10, 25], [25, 25], [25, 10]] as Array<[number, number]>
    const speck = [[2, 2], [6, 2], [6, 6], [2, 6]] as Array<[number, number]>

    expect(filterSmallContours([outer, hole, speck], 3)).toEqual([outer, hole])
    expect(filterSmallContours([outer, hole, speck], 0)).toEqual([outer, hole, speck])
  })

  it('traces a closed rectangular silhouette and removes isolated pixel noise', () => {
    const mask = rectangleMask(32, 32, 4, 5, 25, 26)
    mask[1 * 32 + 1] = 1
    const contours = extractContours(mask, 32, 32)
    expect(contours).toHaveLength(1)
    expect(signedArea(contours[0])).toBeGreaterThan(0)
    const model = generateModel(contours, { length: 60, width: 60, height: 20 })
    expect(model.validation.valid, model.validation.errors.join(' ')).toBe(true)
    expect(model.validation.signedVolume).toBeGreaterThan(0)
  })

  it('preserves a background hole as a clockwise internal contour', () => {
    const mask = rectangleMask(40, 40, 3, 3, 37, 37)
    for (let y = 13; y < 27; y++) {
      for (let x = 13; x < 27; x++) mask[y * 40 + x] = 0
    }
    const contours = extractContours(mask, 40, 40)
    expect(contours).toHaveLength(2)
    expect(contours.map(signedArea).sort((a, b) => a - b)[0]).toBeLessThan(0)
    expect(contours.map(signedArea).sort((a, b) => a - b)[1]).toBeGreaterThan(0)
    const model = generateModel(contours, { length: 80, width: 80, height: 20 })
    expect(model.validation.valid, model.validation.errors.join(' ')).toBe(true)
    expect(model.validation.signedVolume).toBeGreaterThan(0)
  })

  it('repairs diagonal pixel contacts into a simple closed contour', () => {
    const mask = new Uint8Array(16 * 16)
    for (let y = 2; y < 5; y++) {
      for (let x = 2; x < 5; x++) mask[y * 16 + x] = 1
    }
    for (let y = 5; y < 8; y++) {
      for (let x = 5; x < 8; x++) mask[y * 16 + x] = 1
    }
    const contours = extractContours(mask, 16, 16)
    expect(contours).toHaveLength(1)
    const model = generateModel(contours, { length: 40, width: 40, height: 20 })
    expect(model.validation.valid, model.validation.errors.join(' ')).toBe(true)
    expect(model.validation.boundaryEdges).toBe(0)
  })

  it('splits self-touching pixel boundaries into simple contours before simplification', () => {
    const rows = [
      '01100000',
      '00011001',
      '01000001',
      '10111100',
      '10010001',
      '10110010',
      '01110101',
      '01011000',
    ]
    const mask = Uint8Array.from(rows.join('').split('').map(Number))
    const contours = extractContours(mask, 8, 8, 1.45)

    expect(contours.length).toBeGreaterThan(0)
    for (const contour of contours) {
      expect(new Set(contour.map((point) => point.join(','))).size).toBe(contour.length)
    }
  })

  it('rejects masks with dimensions inconsistent with their data', () => {
    expect(() => extractContours(new Uint8Array(4), 3, 3)).toThrow(/invalid dimensions/)
  })

  it('creates valid solids from rasterized circle, eight-tooth gear, and irregular silhouettes', () => {
    const circle = new Uint8Array(100 * 100)
    const gearPoints = Array.from({ length: 32 }, (_, index) => {
      const angle = (index / 32) * Math.PI * 2
      const radius = index % 4 === 1 || index % 4 === 2 ? 42 : 33
      return [50 + Math.cos(angle) * radius, 50 + Math.sin(angle) * radius] as [number, number]
    })
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        if ((x + 0.5 - 50) ** 2 + (y + 0.5 - 50) ** 2 <= 38 ** 2) circle[y * 100 + x] = 1
      }
    }
    const gearMask = polygonMask(100, 100, gearPoints)
    const irregularMask = polygonMask(100, 100, [
      [18, 30], [37, 13], [54, 25], [78, 17], [86, 39], [72, 53],
      [83, 74], [61, 88], [43, 74], [24, 84], [13, 61], [29, 48],
    ])
    for (const [label, mask] of [['circle', circle], ['gear', gearMask], ['irregular', irregularMask]] as const) {
      const contours = extractContours(mask, 100, 100)
      let model: ReturnType<typeof generateModel>
      try {
        model = generateModel(contours, { length: 80, width: 60, height: 20 })
      } catch (error) {
        throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`)
      }
      expect(model.validation.valid, model.validation.errors.join(' ')).toBe(true)
      expect(model.validation.boundaryEdges).toBe(0)
      expect(model.validation.signedVolume).toBeGreaterThan(0)
      model.geometry.dispose()
    }
  })
})
