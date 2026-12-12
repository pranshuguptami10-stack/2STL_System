import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { generateModel, generateProfileModel, validateMesh } from '../../../src/features/modeling/geometry'
import type { Point } from '../../../src/shared/types'

const dimensions = { length: 80, width: 60, height: 20 }

function polygon(points: Point[]): Point[] {
  return points
}

function circle(cx: number, cy: number, radius: number, count = 64): Point[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
  })
}

function gear(teeth: number, cx: number, cy: number, outer: number, inner: number): Point[] {
  return Array.from({ length: teeth * 4 }, (_, index) => {
    const angle = (index / (teeth * 4)) * Math.PI * 2
    const radius = index % 4 === 1 || index % 4 === 2 ? outer : inner
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
  })
}

function expectClosed(contours: Point[][]) {
  const result = generateModel(contours, dimensions)
  expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
  expect(result.validation.boundaryEdges).toBe(0)
  expect(result.validation.nonManifoldEdges).toBe(0)
  expect(result.validation.duplicateFaces).toBe(0)
  expect(result.validation.degenerateTriangles).toBe(0)
  expect(result.validation.inconsistentEdges).toBe(0)
  expect(result.validation.signedVolume).toBeGreaterThan(0)
  result.geometry.computeBoundingBox()
  expect(result.geometry.boundingBox!.max.x - result.geometry.boundingBox!.min.x).toBeCloseTo(dimensions.length, 4)
  expect(result.geometry.boundingBox!.max.y - result.geometry.boundingBox!.min.y).toBeCloseTo(dimensions.width, 4)
  expect(result.geometry.boundingBox!.max.z - result.geometry.boundingBox!.min.z).toBeCloseTo(dimensions.height, 4)
  return result
}

describe('printable silhouette extrusion', () => {
  it('creates a validated rounded, tapered profile with exact bounds', () => {
    const result = generateProfileModel(
      [polygon([[0, 0], [100, 0], [100, 70], [0, 70]])],
      dimensions,
      { rounding: 2, taper: 0.12 },
    )
    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    expect(result.triangleCount).toBeGreaterThan(12)
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.max.x - result.geometry.boundingBox!.min.x).toBeCloseTo(dimensions.length, 4)
    expect(result.geometry.boundingBox!.max.y - result.geometry.boundingBox!.min.y).toBeCloseTo(dimensions.width, 4)
    expect(result.geometry.boundingBox!.max.z - result.geometry.boundingBox!.min.z).toBeCloseTo(dimensions.height, 4)
    const binary = new STLExporter().parse(new Mesh(result.geometry), { binary: true })
    expect(typeof binary).not.toBe('string')
    if (typeof binary === 'string') throw new Error('Expected binary STL output.')
    expect(binary.byteLength).toBe(84 + result.triangleCount * 50)
    result.geometry.dispose()
  })

  it('preserves holes in a rounded profile extrusion', () => {
    const result = generateProfileModel(
      [circle(50, 50, 45), circle(50, 50, 18)],
      dimensions,
      { rounding: 1.5, taper: -0.08 },
    )
    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    expect(result.validation.boundaryEdges).toBe(0)
    expect(result.validation.signedVolume).toBeGreaterThan(0)
    result.geometry.dispose()
  })

  it('reduces beveling when close outline regions would otherwise intersect', () => {
    const result = generateProfileModel([
      polygon([[0, 0], [40, 0], [40, 30], [0, 30]]),
      polygon([[41, 0], [81, 0], [81, 30], [41, 30]]),
    ], dimensions, { rounding: 2, taper: 0 })

    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    expect(result.validation.selfIntersections).toBe(0)
    expect(result.warnings?.[0]).toMatch(/rounding was reduced/i)
    expect(result.warnings?.[1]).toMatch(/disconnected solid components/i)
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.max.x - result.geometry.boundingBox!.min.x).toBeCloseTo(dimensions.length, 4)
    expect(result.geometry.boundingBox!.max.y - result.geometry.boundingBox!.min.y).toBeCloseTo(dimensions.width, 4)
    expect(result.geometry.boundingBox!.max.z - result.geometry.boundingBox!.min.z).toBeCloseTo(dimensions.height, 4)
    result.geometry.dispose()
  })

  it('creates a watertight solid from a circle', () => {
    const result = expectClosed([circle(50, 50, 40)])
    expect(result.triangleCount).toBeGreaterThan(100)
  })

  it('converts requested centimeter dimensions into millimeter geometry', () => {
    const result = generateModel(
      [[[0, 0], [10, 0], [10, 8], [0, 8]]],
      { length: 8, width: 6, height: 2 },
      { units: 'cm' },
    )
    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    expect(result.dimensions).toEqual({ length: 80, width: 60, height: 20 })
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.getSize(new Vector3()).toArray())
      .toEqual([expect.closeTo(80, 4), expect.closeTo(60, 4), expect.closeTo(20, 4)])
    result.geometry.dispose()
  })

  it('defaults requested dimensions to millimeters and centers the image-space transform', () => {
    const result = generateModel(
      [[[0, 0], [10, 0], [10, 8], [0, 8]]],
      { length: 80, width: 60, height: 20 },
    )
    expect(result.dimensions).toEqual({ length: 80, width: 60, height: 20 })
    const position = result.geometry.getAttribute('position')
    const hasVertex = (x: number, y: number, z: number) =>
      Array.from({ length: position.count }, (_, index) =>
        [position.getX(index), position.getY(index), position.getZ(index)])
        .some(([px, py, pz]) =>
          Math.abs(px - x) < 1e-5 && Math.abs(py - y) < 1e-5 && Math.abs(pz - z) < 1e-5)
    expect(hasVertex(-40, 30, 10)).toBe(true)
    expect(hasVertex(40, -30, -10)).toBe(true)
    expect(result.validation.signedVolume).toBeGreaterThan(0)
    result.geometry.dispose()
  })

  it('classifies shuffled nested contours independent of winding direction', () => {
    const outer = circle(50, 50, 45).reverse()
    const hole = circle(50, 50, 28)
    const island = circle(50, 50, 10).reverse()
    const result = expectClosed([island, outer, hole])
    expect(result.validation.connectedShells).toBe(2)
    result.geometry.dispose()
  })

  it('preserves nested holes and islands when every contour is reversed', () => {
    const result = expectClosed([
      circle(50, 50, 45).reverse(),
      circle(50, 50, 24).reverse(),
      circle(50, 50, 9).reverse(),
    ])
    expect(result.validation.connectedShells).toBe(2)
    result.geometry.dispose()
  })

  it('validates and exports a high-resolution mesh near the reported triangle count', () => {
    const result = expectClosed([circle(50, 50, 40, 2361)])
    expect(result.triangleCount).toBeGreaterThan(9400)
    const binary = new STLExporter().parse(new Mesh(result.geometry), { binary: true })
    expect(typeof binary).not.toBe('string')
    if (typeof binary === 'string') throw new Error('Expected binary STL output.')
    expect(binary.byteLength).toBe(84 + result.triangleCount * 50)
    result.geometry.dispose()
  })

  it('creates a watertight solid from a rectangle after cleaning duplicate and collinear points', () => {
    const result = expectClosed([polygon([
      [0, 0], [20, 0], [40, 0], [40, 30], [40, 30], [0, 30], [0, 0],
    ])])
    expect(result.triangleCount).toBe(12)
  })

  it('preserves a central hole and nested island as separate solid shells', () => {
    const result = expectClosed([
      circle(50, 50, 45),
      circle(50, 50, 24),
      circle(50, 50, 9),
    ])
    expect(result.triangleCount).toBeGreaterThan(300)
  })

  it('creates a watertight eight-tooth gear', () => {
    expectClosed([gear(8, 50, 50, 45, 37)])
  })

  it('creates a watertight complex silhouette with multiple holes and disconnected regions', () => {
    expectClosed([
      gear(13, 45, 50, 43, 35),
      circle(45, 50, 12, 24),
      circle(45, 50, 5, 16),
      [[108, 16], [119, 17], [126, 25], [124, 36], [115, 43], [105, 38], [101, 28]],
    ])
  })

  it('rejects self-intersecting contours with a specific error', () => {
    expect(() => generateModel([[
      [0, 0], [40, 40], [0, 40], [40, 0],
    ]], dimensions)).toThrow(/crosses itself/)
  })

  it('rejects malformed, non-finite, and degenerate contours with actionable errors', () => {
    expect(() => generateModel([[
      [0, 0], [Number.NaN, 10], [10, 10],
    ]], dimensions)).toThrow(/point 2 in contour 1 must contain two finite coordinates/i)
    expect(() => generateModel([[
      [0, 0], [10, 0], [20, 0], [0, 0],
    ]], dimensions)).toThrow(/contour 1 is degenerate/i)
    expect(() => generateModel([null as unknown as Point[]], dimensions))
      .toThrow(/contour 1 must be an array/i)
  })

  it('rejects touching and intersecting contours instead of assigning ambiguous parents', () => {
    expect(() => generateModel([
      [[0, 0], [20, 0], [20, 20], [0, 20]],
      [[20, 5], [30, 5], [30, 15], [20, 15]],
    ], dimensions)).toThrow(/contours 1 and 2 touch or intersect/i)
    expect(() => generateModel([
      [[0, 0], [30, 0], [30, 30], [0, 30]],
      [[20, 10], [40, 10], [40, 20], [20, 20]],
    ], dimensions)).toThrow(/contours 1 and 2 touch or intersect/i)
  })

  it('reports broken topology, duplicated faces, and invalid volume', () => {
    const open = expectClosed([[[0, 0], [40, 0], [40, 30], [0, 30]]]).geometry
    const duplicate = open.clone()
    duplicate.setIndex([...open.getIndex()!.array, ...open.getIndex()!.array.slice(0, 3)])
    const invalid = validateMesh(duplicate)
    expect(invalid.duplicateFaces).toBeGreaterThan(0)
    expect(invalid.nonManifoldEdges).toBeGreaterThan(0)
    expect(invalid.errors.some((error) => error.includes('duplicate triangle'))).toBe(true)
    duplicate.dispose()

    const inward = open.clone()
    const reversedIndices = [...open.getIndex()!.array]
    for (let face = 0; face < reversedIndices.length; face += 3) {
      const second = reversedIndices[face + 1]
      reversedIndices[face + 1] = reversedIndices[face + 2]
      reversedIndices[face + 2] = second
    }
    inward.setIndex(reversedIndices)
    const inverted = validateMesh(inward)
    expect(inverted.inconsistentEdges).toBe(0)
    expect(inverted.signedVolume).toBeLessThan(0)
    expect(inverted.errors.some((error) => error.includes('wound inward'))).toBe(true)
    inward.dispose()
    open.dispose()
  })

  it('detects intersecting disconnected surfaces', () => {
    const first = generateModel([[[0, 0], [20, 0], [20, 20], [0, 20]]], {
      length: 30, width: 30, height: 20,
    }).geometry
    const second = generateModel([[[0, 0], [20, 0], [20, 20], [0, 20]]], {
      length: 30, width: 30, height: 20,
    }).geometry
    const firstPositions = first.getAttribute('position')
    const secondPositions = second.getAttribute('position')
    const mergedPositions: number[] = []
    for (let vertex = 0; vertex < firstPositions.count; vertex++) {
      mergedPositions.push(firstPositions.getX(vertex), firstPositions.getY(vertex), firstPositions.getZ(vertex))
    }
    const vertexOffset = firstPositions.count
    for (let vertex = 0; vertex < secondPositions.count; vertex++) {
      mergedPositions.push(secondPositions.getX(vertex) + 10, secondPositions.getY(vertex), secondPositions.getZ(vertex))
    }
    const mergedIndices = [
      ...first.getIndex()!.array,
      ...Array.from(second.getIndex()!.array, (index) => index + vertexOffset),
    ]
    const overlap = new BufferGeometry()
    overlap.setAttribute('position', new Float32BufferAttribute(mergedPositions, 3))
    overlap.setIndex(mergedIndices)
    const validation = validateMesh(overlap)
    expect(validation.selfIntersections).toBeGreaterThan(0)
    expect(validation.errors.some((error) => error.includes('intersecting triangle pair'))).toBe(true)
    overlap.dispose()
    first.dispose()
    second.dispose()
  })

  it('detects shells pinched together at a single vertex', () => {
    const first = generateModel([[[0, 0], [20, 0], [20, 20], [0, 20]]], {
      length: 30, width: 30, height: 20,
    }).geometry
    const second = generateModel([[[0, 0], [20, 0], [20, 20], [0, 20]]], {
      length: 30, width: 30, height: 20,
    }).geometry
    const positions = first.getAttribute('position')
    const secondPositions = second.getAttribute('position')
    const mergedPositions: number[] = []
    for (let vertex = 0; vertex < positions.count; vertex++) {
      mergedPositions.push(positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex))
    }
    const vertexOffset = positions.count
    for (let vertex = 0; vertex < secondPositions.count; vertex++) {
      mergedPositions.push(secondPositions.getX(vertex) + 30, secondPositions.getY(vertex) + 30, secondPositions.getZ(vertex) + 20)
    }
    const mergedIndices = [
      ...first.getIndex()!.array,
      ...Array.from(second.getIndex()!.array, (index) => index + vertexOffset),
    ]
    const pinched = new BufferGeometry()
    pinched.setAttribute('position', new Float32BufferAttribute(mergedPositions, 3))
    pinched.setIndex(mergedIndices)
    const validation = validateMesh(pinched)
    expect(validation.connectedShells).toBe(2)
    expect(validation.nonManifoldVertices).toBeGreaterThan(0)
    expect(validation.errors.some((error) => error.includes('triangle fan'))).toBe(true)
    pinched.dispose()
    first.dispose()
    second.dispose()
  })

  it('exports a valid binary STL with the requested 20 mm thickness', () => {
    const result = expectClosed([circle(50, 50, 35)])
    const binary = new STLExporter().parse(new Mesh(result.geometry), { binary: true })
    expect(typeof binary).not.toBe('string')
    if (typeof binary === 'string') throw new Error('Expected binary STL output.')
    const bytes = new Uint8Array(binary.buffer, binary.byteOffset, binary.byteLength)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const triangles = view.getUint32(80, true)
    expect(bytes.byteLength).toBe(84 + triangles * 50)
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let offset = 84; offset < bytes.byteLength; offset += 50) {
      for (let vertex = 0; vertex < 3; vertex++) {
        for (let axis = 0; axis < 3; axis++) {
          const value = view.getFloat32(offset + 12 + vertex * 12 + axis * 4, true)
          min[axis] = Math.min(min[axis], value)
          max[axis] = Math.max(max[axis], value)
        }
      }
    }
    expect(max.map((value, axis) => value - min[axis])).toEqual([
      expect.closeTo(80, 5),
      expect.closeTo(60, 5),
      expect.closeTo(20, 5),
    ])
    result.geometry.dispose()
  })
})
