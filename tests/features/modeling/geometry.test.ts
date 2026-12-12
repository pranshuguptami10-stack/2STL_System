import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import {
  createDiagnosticOverlayGeometry,
  generateModel,
  generateProfileModel,
  validateMesh,
} from '../../../src/features/modeling/geometry'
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

type Point3 = [number, number, number]

function meshFromFaces(faces: Point3[][]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(faces.flatMap((face) => face.flat()), 3),
  )
  return geometry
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
    expect(result.validation.connectedShells).toBe(2)
    expect(result.validation.shellVolumes).toHaveLength(2)
    expect(result.validation.repairSuggestions?.some(({ code }) => code === 'disconnected-shells')).toBe(true)
    expect(result.warnings?.[0]).toMatch(/rounding was reduced/i)
    expect(result.warnings?.[1]).toMatch(/disconnected solid components/i)
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.max.x - result.geometry.boundingBox!.min.x).toBeCloseTo(dimensions.length, 4)
    expect(result.geometry.boundingBox!.max.y - result.geometry.boundingBox!.min.y).toBeCloseTo(dimensions.width, 4)
    expect(result.geometry.boundingBox!.max.z - result.geometry.boundingBox!.min.z).toBeCloseTo(dimensions.height, 4)
    result.geometry.dispose()
  })

  it('limits rounding from a thin contour-to-hole clearance and preserves exact bounds', () => {
    const result = generateProfileModel([
      [[0, 0], [100, 0], [100, 100], [0, 100]],
      [[2, 20], [20, 20], [20, 80], [2, 80]],
    ], dimensions, { rounding: 2, taper: 0 })

    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    expect(result.warnings?.[0]).toMatch(/rounding was reduced/i)
    const effectiveRounding = result.warnings?.[0].match(/reduced to ([\d.]+) mm/i)?.[1]
    expect(Number(effectiveRounding)).toBeGreaterThan(0)
    expect(Number(effectiveRounding)).toBeLessThan(2)
    expect(result.geometry.boundingBox).not.toBeNull()
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.getSize(new Vector3()).toArray()).toEqual([
      expect.closeTo(dimensions.length, 4),
      expect.closeTo(dimensions.width, 4),
      expect.closeTo(dimensions.height, 4),
    ])
    result.geometry.dispose()
  })

  it('keeps very small requested profile dimensions positive and exact', () => {
    const smallDimensions = { length: 0.2, width: 0.15, height: 0.1 }
    const result = generateProfileModel(
      [[[0, 0], [10, 0], [10, 10], [0, 10]]],
      smallDimensions,
      { rounding: 0.02, taper: 0 },
    )
    expect(result.validation.valid, result.validation.errors.join(' ')).toBe(true)
    result.geometry.computeBoundingBox()
    expect(result.geometry.boundingBox!.getSize(new Vector3()).toArray()).toEqual([
      expect.closeTo(smallDimensions.length, 5),
      expect.closeTo(smallDimensions.width, 5),
      expect.closeTo(smallDimensions.height, 5),
    ])
    result.geometry.dispose()
  })

  it('rejects profile rounding and taper settings outside their supported ranges', () => {
    const contour = [[[0, 0], [10, 0], [10, 10], [0, 10]]]
    expect(() => generateProfileModel(contour, dimensions, { rounding: -0.1, taper: 0 }))
      .toThrow(/Invalid profile settings/i)
    expect(() => generateProfileModel(contour, dimensions, { rounding: 1, taper: 0.31 }))
      .toThrow(/Invalid profile settings/i)
  })

  it('defines positive taper as wider at the top and negative taper as wider at the bottom', () => {
    const contour = [[[0, 0], [100, 0], [100, 80], [0, 80]]]
    const capWidth = (geometry: ReturnType<typeof generateProfileModel>['geometry'], z: number) => {
      const position = geometry.getAttribute('position')
      const xs = Array.from({ length: position.count }, (_, index) => index)
        .filter((index) => Math.abs(position.getZ(index) - z) < 1e-5)
        .map((index) => position.getX(index))
      return Math.max(...xs) - Math.min(...xs)
    }
    const positive = generateProfileModel(contour, dimensions, { rounding: 0, taper: 0.2 })
    const negative = generateProfileModel(contour, dimensions, { rounding: 0, taper: -0.2 })
    expect(positive.validation.valid, positive.validation.errors.join(' ')).toBe(true)
    expect(negative.validation.valid, negative.validation.errors.join(' ')).toBe(true)
    expect(capWidth(positive.geometry, dimensions.height / 2))
      .toBeGreaterThan(capWidth(positive.geometry, -dimensions.height / 2))
    expect(capWidth(negative.geometry, -dimensions.height / 2))
      .toBeGreaterThan(capWidth(negative.geometry, dimensions.height / 2))
    expect(positive.validation.signedVolume).toBeGreaterThan(0)
    expect(negative.validation.signedVolume).toBeGreaterThan(0)
    positive.geometry.dispose()
    negative.geometry.dispose()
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
    const closedValidation = validateMesh(open)
    expect(closedValidation.shellVolumes).toHaveLength(1)
    expect(closedValidation.shellVolumes?.[0]).toMatchObject({ faceCount: 12, orientation: 'outward' })
    expect(closedValidation.signedVolume).toBeCloseTo(closedValidation.shellVolumes![0].signedVolume)

    const duplicate = open.clone()
    duplicate.setIndex([...open.getIndex()!.array, ...open.getIndex()!.array.slice(0, 3)])
    const invalid = validateMesh(duplicate)
    expect(invalid.duplicateFaces).toBeGreaterThan(0)
    expect(invalid.nonManifoldEdges).toBeGreaterThan(0)
    expect(invalid.errors.some((error) => error.includes('duplicate triangle'))).toBe(true)
    expect(invalid.faceIssues?.filter(({ issues }) => issues.includes('duplicate-face')).length).toBe(2)
    const duplicateSuggestion = invalid.repairSuggestions?.find(({ code }) => code === 'duplicate-faces')
    expect(duplicateSuggestion?.effect).toMatch(/repair copy/i)
    expect(duplicateSuggestion?.limitations).toMatch(/revalidate/i)

    const sourcePositions = [...duplicate.getAttribute('position').array]
    const sourceIndices = [...duplicate.getIndex()!.array]
    const overlay = createDiagnosticOverlayGeometry(
      duplicate,
      invalid.faceIssues?.map(({ faceIndex }) => faceIndex) ?? [],
    )
    expect(overlay).not.toBeNull()
    expect(overlay!.getAttribute('position').count).toBe(
      (invalid.faceIssues?.length ?? 0) * 3,
    )
    expect([...duplicate.getAttribute('position').array]).toEqual(sourcePositions)
    expect([...duplicate.getIndex()!.array]).toEqual(sourceIndices)
    expect(overlay).not.toBe(duplicate)
    overlay?.dispose()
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
    expect(inverted.shellVolumes?.[0].orientation).toBe('inward')
    expect(inverted.faceIssues?.every(({ issues }) => issues.includes('inward-shell'))).toBe(true)
    expect(inverted.repairSuggestions?.some(({ code }) => code === 'face-winding')).toBe(true)
    inward.dispose()
    open.dispose()
  })

  it('reports boundary edges and degenerate faces without mutating inspected geometry', () => {
    const open = meshFromFaces([[
      [0, 0, 0], [2, 0, 0], [0, 2, 0],
    ]])
    const openResult = validateMesh(open)
    expect(openResult.boundaryEdges).toBe(3)
    expect(openResult.nonManifoldVertices).toBe(0)
    expect(openResult.faceIssues).toContainEqual({
      faceIndex: 0,
      issues: ['boundary-edge', 'zero-volume-shell'],
    })
    expect(openResult.repairSuggestions?.some(({ code }) => code === 'boundary-edges')).toBe(true)
    open.dispose()

    const degenerate = meshFromFaces([[
      [0, 0, 0], [1, 0, 0], [2, 0, 0],
    ]])
    const before = [...degenerate.getAttribute('position').array]
    const degenerateResult = validateMesh(degenerate)
    expect(degenerateResult.degenerateTriangles).toBe(1)
    expect(degenerateResult.faceIssues?.some(({ faceIndex, issues }) =>
      faceIndex === 0 && issues.includes('degenerate-triangle'))).toBe(true)
    expect(degenerateResult.repairSuggestions?.some(({ code }) => code === 'degenerate-faces')).toBe(true)
    expect([...degenerate.getAttribute('position').array]).toEqual(before)
    degenerate.dispose()
  })

  it('reports non-manifold edges and inconsistent winding on affected faces', () => {
    const a: Point3 = [0, 0, 0]
    const b: Point3 = [2, 0, 0]
    const nonManifold = meshFromFaces([
      [a, b, [0, 2, 0]],
      [b, a, [0, -2, 0]],
      [a, b, [0, 0, 2]],
    ])
    const nonManifoldResult = validateMesh(nonManifold)
    expect(nonManifoldResult.nonManifoldEdges).toBeGreaterThan(0)
    expect(nonManifoldResult.faceIssues?.filter(({ issues }) =>
      issues.includes('non-manifold-edge')).length).toBe(3)
    nonManifold.dispose()

    const winding = meshFromFaces([
      [[0, 0, 0], [2, 0, 0], [2, 2, 0]],
      [[0, 0, 0], [0, 2, 0], [2, 2, 0]],
    ])
    const windingResult = validateMesh(winding)
    expect(windingResult.inconsistentEdges).toBe(1)
    expect(windingResult.faceIssues?.filter(({ issues }) =>
      issues.includes('inconsistent-winding')).length).toBe(2)
    expect(windingResult.repairSuggestions?.some(({ code }) => code === 'face-winding')).toBe(true)
    winding.dispose()
  })

  it('reports zero-volume shells and invalid coordinate or index data', () => {
    const flatTetrahedron = meshFromFaces([
      [[0, 0, 0], [0, 1, 0], [1, 0, 0]],
      [[0, 0, 0], [1, 0, 0], [1, 1, 0]],
      [[1, 0, 0], [0, 1, 0], [1, 1, 0]],
      [[0, 1, 0], [0, 0, 0], [1, 1, 0]],
    ])
    const flatValidation = validateMesh(flatTetrahedron)
    expect(flatValidation.shellVolumes).toHaveLength(1)
    expect(flatValidation.shellVolumes?.[0].orientation).toBe('zero')
    expect(flatValidation.faceIssues?.every(({ issues }) => issues.includes('zero-volume-shell'))).toBe(true)
    flatTetrahedron.dispose()

    const invalidCoordinates = meshFromFaces([[
      [0, 0, 0], [1, 0, 0], [0, 1, 0],
    ]])
    invalidCoordinates.getAttribute('position').setX(0, Number.NaN)
    const coordinateValidation = validateMesh(invalidCoordinates)
    expect(coordinateValidation.invalidCoordinates).toBe(1)
    expect(coordinateValidation.faceIssues?.some(({ issues }) =>
      issues.includes('invalid-coordinate'))).toBe(true)
    invalidCoordinates.dispose()

    const invalidIndex = new BufferGeometry()
    invalidIndex.setAttribute('position', new Float32BufferAttribute([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
    ], 3))
    invalidIndex.setIndex([0, 1, 5])
    const indexValidation = validateMesh(invalidIndex)
    expect(indexValidation.invalidIndices).toBe(1)
    expect(indexValidation.faceIssues?.[0].issues).toContain('invalid-index')
    invalidIndex.dispose()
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
    expect(validation.faceIssues?.filter(({ issues }) => issues.includes('self-intersection')).length).toBeGreaterThan(0)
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
    expect(validation.shellVolumes).toHaveLength(2)
    expect(validation.signedVolume).toBeCloseTo(
      validation.shellVolumes!.reduce((total, shell) => total + shell.signedVolume, 0),
    )
    expect(validation.nonManifoldVertices).toBeGreaterThan(0)
    expect(validation.errors.some((error) => error.includes('triangle fan'))).toBe(true)
    expect(validation.repairSuggestions?.some(({ code }) => code === 'disconnected-shells')).toBe(true)
    expect(validation.faceIssues?.some(({ issues }) => issues.includes('non-manifold-vertex'))).toBe(true)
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
