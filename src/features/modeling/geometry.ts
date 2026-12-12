import { Box3, BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape, ShapeUtils, Triangle, Vector2, Vector3 } from 'three'
import { getContourBounds } from '../image-processing/imageProcessing'
import { PipelineError, wrapPipelineError } from '../../shared/errors/pipelineErrors'
import type { Point } from '../../shared/types'

export interface ModelDimensions {
  length: number
  width: number
  height: number
}

export type MeshIssueCode =
  | 'boundary-edge'
  | 'non-manifold-edge'
  | 'duplicate-face'
  | 'degenerate-triangle'
  | 'inconsistent-winding'
  | 'non-manifold-vertex'
  | 'self-intersection'
  | 'inward-shell'
  | 'zero-volume-shell'
  | 'invalid-coordinate'
  | 'invalid-index'

export interface MeshFaceIssue {
  faceIndex: number
  issues: MeshIssueCode[]
}

export interface MeshShellVolume {
  shellIndex: number
  faceCount: number
  signedVolume: number
  orientation: 'outward' | 'inward' | 'zero'
}

export interface MeshRepairSuggestion {
  code: string
  title: string
  effect: string
  limitations: string
}

export interface MeshValidation {
  valid: boolean
  errors: string[]
  boundaryEdges: number
  nonManifoldEdges: number
  duplicateFaces: number
  degenerateTriangles: number
  inconsistentEdges: number
  nonManifoldVertices: number
  selfIntersections: number
  connectedShells: number
  signedVolume: number
  /** Added diagnostics are optional so existing validation objects remain assignable. */
  faceIssues?: MeshFaceIssue[]
  shellVolumes?: MeshShellVolume[]
  repairSuggestions?: MeshRepairSuggestion[]
  invalidCoordinates?: number
  invalidIndices?: number
  sourceGeometry?: BufferGeometry
  sourcePositionVersion?: number
  sourceIndexVersion?: number | null
}

export interface GeneratedModel {
  geometry: BufferGeometry
  triangleCount: number
  dimensions: ModelDimensions
  validation: MeshValidation
  warnings?: string[]
}

export interface ProfileOptions {
  rounding: number
  taper: number
}

export type GeometryUnit = 'mm' | 'cm' | 'm'

export interface ModelGenerationOptions {
  /** Unit used by the requested dimensions. Output geometry and dimensions are always millimeters. */
  units?: GeometryUnit
}

interface Contour {
  points: Point[]
  area: number
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  parent: number | null
  depth: number
}

const AREA_EPSILON = 1e-8
const COORDINATE_EPSILON = 1e-7

function signedArea(points: Point[]) {
  let area = 0
  for (let index = 0; index < points.length; index++) {
    const current = points[index]
    const next = points[(index + 1) % points.length]
    area += current[0] * next[1] - next[0] * current[1]
  }
  return area / 2
}

function samePoint(a: Point, b: Point) {
  return Math.abs(a[0] - b[0]) <= COORDINATE_EPSILON &&
    Math.abs(a[1] - b[1]) <= COORDINATE_EPSILON
}

function cleanContour(input: Point[], contourIndex: number): Point[] {
  if (!Array.isArray(input)) {
    throw new Error(`Contour ${contourIndex + 1} must be an array of 2D points.`)
  }
  const points: Point[] = []
  for (let pointIndex = 0; pointIndex < input.length; pointIndex++) {
    const point = input[pointIndex]
    if (!Array.isArray(point) || point.length !== 2 ||
      !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      throw new Error(`Point ${pointIndex + 1} in contour ${contourIndex + 1} must contain two finite coordinates.`)
    }
    if (!points.length || !samePoint(point, points[points.length - 1])) {
      points.push([point[0], point[1]])
    }
  }
  if (points.length > 1 && samePoint(points[0], points[points.length - 1])) points.pop()

  let simplified = points
  while (simplified.length >= 3) {
    const next = simplified.filter((current, index) => {
      const previous = simplified[(index + simplified.length - 1) % simplified.length]
      const following = simplified[(index + 1) % simplified.length]
      const cross = (current[0] - previous[0]) * (following[1] - current[1]) -
        (current[1] - previous[1]) * (following[0] - current[0])
      return Math.abs(cross) > COORDINATE_EPSILON ||
        (current[0] - previous[0]) * (current[0] - following[0]) +
        (current[1] - previous[1]) * (current[1] - following[1]) > COORDINATE_EPSILON
    })
    if (next.length === simplified.length) break
    simplified = next
  }
  if (simplified.length < 3) {
    throw new Error(`Contour ${contourIndex + 1} is degenerate after duplicate and collinear points are removed.`)
  }
  return simplified
}

function orient(a: Point, b: Point, c: Point) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function onSegment(a: Point, b: Point, point: Point) {
  return Math.abs(orient(a, b, point)) <= COORDINATE_EPSILON &&
    point[0] >= Math.min(a[0], b[0]) - COORDINATE_EPSILON &&
    point[0] <= Math.max(a[0], b[0]) + COORDINATE_EPSILON &&
    point[1] >= Math.min(a[1], b[1]) - COORDINATE_EPSILON &&
    point[1] <= Math.max(a[1], b[1]) + COORDINATE_EPSILON
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const abC = orient(a, b, c)
  const abD = orient(a, b, d)
  const cdA = orient(c, d, a)
  const cdB = orient(c, d, b)
  if (((abC > COORDINATE_EPSILON && abD < -COORDINATE_EPSILON) ||
      (abC < -COORDINATE_EPSILON && abD > COORDINATE_EPSILON)) &&
    ((cdA > COORDINATE_EPSILON && cdB < -COORDINATE_EPSILON) ||
      (cdA < -COORDINATE_EPSILON && cdB > COORDINATE_EPSILON))) return true
  return onSegment(a, b, c) || onSegment(a, b, d) ||
    onSegment(c, d, a) || onSegment(c, d, b)
}

function selfIntersects(points: Point[]) {
  const segments = points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    return {
      index,
      nextIndex: (index + 1) % points.length,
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
      if (active[index].maxX < segment.minX - COORDINATE_EPSILON) active.splice(index, 1)
    }
    for (const candidate of active) {
      if (candidate.maxY < segment.minY - COORDINATE_EPSILON ||
        segment.maxY < candidate.minY - COORDINATE_EPSILON) continue
      if (candidate.index === segment.index ||
        candidate.nextIndex === segment.index ||
        segment.nextIndex === candidate.index) continue
      if (segmentsIntersect(candidate.a, candidate.b, segment.a, segment.b)) return true
    }
    active.push(segment)
  }
  return false
}

function contourBounds(points: Point[]) {
  return points.reduce((bounds, [x, y]) => ({
    minX: Math.min(bounds.minX, x),
    minY: Math.min(bounds.minY, y),
    maxX: Math.max(bounds.maxX, x),
    maxY: Math.max(bounds.maxY, y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
}

function boundsContain(outer: Contour['bounds'], inner: Contour['bounds']) {
  return outer.minX <= inner.minX + COORDINATE_EPSILON &&
    outer.maxX >= inner.maxX - COORDINATE_EPSILON &&
    outer.minY <= inner.minY + COORDINATE_EPSILON &&
    outer.maxY >= inner.maxY - COORDINATE_EPSILON
}

function boundsOverlap(a: Contour['bounds'], b: Contour['bounds']) {
  return a.minX <= b.maxX + COORDINATE_EPSILON &&
    a.maxX >= b.minX - COORDINATE_EPSILON &&
    a.minY <= b.maxY + COORDINATE_EPSILON &&
    a.maxY >= b.minY - COORDINATE_EPSILON
}

function containmentState(inner: Contour, outer: Contour): 'contained' | 'outside' | 'ambiguous' {
  if (!boundsContain(outer.bounds, inner.bounds)) return 'outside'
  const inside = inner.points.map((point) => pointInPolygon(point, outer.points))
  if (inside.every(Boolean)) return 'contained'
  if (inside.every((value) => !value)) return 'outside'
  return 'ambiguous'
}

function pointInPolygon(point: Point, polygon: Point[]) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    if (onSegment(a, b, point)) return false
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside
    }
  }
  return inside
}

function contoursTouch(a: Contour, b: Contour) {
  if (!boundsOverlap(a.bounds, b.bounds)) return false
  for (let i = 0; i < a.points.length; i++) {
    const aNext = a.points[(i + 1) % a.points.length]
    for (let j = 0; j < b.points.length; j++) {
      const bNext = b.points[(j + 1) % b.points.length]
      if (Math.max(a.points[i][0], aNext[0]) < Math.min(b.points[j][0], bNext[0]) - COORDINATE_EPSILON ||
        Math.max(b.points[j][0], bNext[0]) < Math.min(a.points[i][0], aNext[0]) - COORDINATE_EPSILON ||
        Math.max(a.points[i][1], aNext[1]) < Math.min(b.points[j][1], bNext[1]) - COORDINATE_EPSILON ||
        Math.max(b.points[j][1], bNext[1]) < Math.min(a.points[i][1], aNext[1]) - COORDINATE_EPSILON) continue
      if (segmentsIntersect(a.points[i], aNext, b.points[j], bNext)) return true
    }
  }
  return false
}

function classifyContours(contours: Point[][]): Contour[] {
  if (!Array.isArray(contours) || !contours.length) throw new Error('No silhouette contours were found.')
  const normalized = contours.map((contour, index) => {
    const points = cleanContour(contour, index)
    if (selfIntersects(points)) {
      throw new Error(`Contour ${index + 1} crosses itself. Adjust the image threshold or simplify the silhouette.`)
    }
    const area = Math.abs(signedArea(points))
    if (area <= AREA_EPSILON) {
      throw new Error(`Contour ${index + 1} has zero area after duplicate and collinear points are removed.`)
    }
    return { points, area, bounds: contourBounds(points), parent: null as number | null, depth: 0 }
  })

  for (let first = 0; first < normalized.length; first++) {
    for (let second = first + 1; second < normalized.length; second++) {
      if (contoursTouch(normalized[first], normalized[second])) {
        throw new Error(`Contours ${first + 1} and ${second + 1} touch or intersect. Adjust threshold so each region is clearly separated.`)
      }
    }
  }

  for (let index = 0; index < normalized.length; index++) {
    const contour = normalized[index]
    let parent: number | null = null
    for (let candidate = 0; candidate < normalized.length; candidate++) {
      if (candidate === index || normalized[candidate].area <= contour.area) continue
      const state = containmentState(contour, normalized[candidate])
      if (state === 'ambiguous') {
        throw new Error(`Contours ${index + 1} and ${candidate + 1} overlap without a clear containment relationship. Adjust threshold so each region is clearly separated.`)
      }
      if (state === 'contained' &&
        (parent === null || normalized[candidate].area < normalized[parent].area)) {
        parent = candidate
      }
    }
    contour.parent = parent
  }
  const getDepth = (index: number, ancestry = new Set<number>()): number => {
    if (ancestry.has(index)) throw new Error('Silhouette contours have an invalid containment cycle.')
    const parent = normalized[index].parent
    if (parent === null) return 0
    ancestry.add(index)
    return getDepth(parent, ancestry) + 1
  }
  normalized.forEach((contour, index) => { contour.depth = getDepth(index) })
  return normalized
}

function ensureWinding(points: Point[], counterClockwise: boolean) {
  const isCounterClockwise = signedArea(points) > 0
  return isCounterClockwise === counterClockwise ? points : [...points].reverse()
}

function pointSegmentDistance(point: Point, start: Point, end: Point) {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const lengthSquared = dx * dx + dy * dy
  const projection = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared))
  return Math.hypot(point[0] - (start[0] + projection * dx), point[1] - (start[1] + projection * dy))
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point) {
  if (segmentsIntersect(a, b, c, d)) return 0
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  )
}

function getProfileClearance(contours: Point[][]) {
  const segments = contours.flatMap((points, contourIndex) => points.map((a, index) => {
    const b = points[(index + 1) % points.length]
    return {
      contourIndex,
      index,
      count: points.length,
      a,
      b,
      minX: Math.min(a[0], b[0]),
      maxX: Math.max(a[0], b[0]),
      minY: Math.min(a[1], b[1]),
      maxY: Math.max(a[1], b[1]),
      dx: b[0] - a[0],
      dy: b[1] - a[1],
    }
  })).sort((a, b) => a.minX - b.minX || a.minY - b.minY)

  let clearance = Infinity
  for (let first = 0; first < segments.length; first++) {
    const a = segments[first]
    const aLength = Math.hypot(a.dx, a.dy)
    if (aLength <= COORDINATE_EPSILON) continue
    for (let second = first + 1; second < segments.length; second++) {
      const b = segments[second]
      if (b.minX - a.maxX >= clearance) break
      if (a.contourIndex === b.contourIndex) {
        const indexDistance = Math.abs(a.index - b.index)
        if (Math.min(indexDistance, a.count - indexDistance) <= 1) continue
      }
      const bLength = Math.hypot(b.dx, b.dy)
      if (bLength <= COORDINATE_EPSILON) continue
      const directionDot = (a.dx * b.dx + a.dy * b.dy) / (aLength * bLength)
      if (directionDot > -0.5) continue
      const gapX = Math.max(0, a.minX - b.maxX, b.minX - a.maxX)
      const gapY = Math.max(0, a.minY - b.maxY, b.minY - a.maxY)
      if (Math.hypot(gapX, gapY) >= clearance) continue
      clearance = Math.min(clearance, segmentDistance(a.a, a.b, b.a, b.b))
    }
  }
  return clearance
}

function coordinateKey(point: Point, z: number) {
  const precision = 1 / COORDINATE_EPSILON
  return `${Math.round(point[0] * precision)},${Math.round(point[1] * precision)},${Math.round(z * precision)}`
}

function getAttributeVersion(attribute: { version?: number; data?: { version: number } } | null | undefined) {
  return attribute?.version ?? attribute?.data?.version
}

function trianglesIntersect(first: Triangle, second: Triangle) {
  const firstEdges = [
    new Vector3().subVectors(first.b, first.a),
    new Vector3().subVectors(first.c, first.b),
    new Vector3().subVectors(first.a, first.c),
  ]
  const secondEdges = [
    new Vector3().subVectors(second.b, second.a),
    new Vector3().subVectors(second.c, second.b),
    new Vector3().subVectors(second.a, second.c),
  ]
  const firstNormal = new Vector3().crossVectors(firstEdges[0], firstEdges[1])
  const secondNormal = new Vector3().crossVectors(secondEdges[0], secondEdges[1])
  const axes = [
    firstNormal,
    secondNormal,
    ...firstEdges.flatMap((edge) => secondEdges.map((other) => new Vector3().crossVectors(edge, other))),
  ]
  if (new Vector3().crossVectors(firstNormal, secondNormal).lengthSq() <= AREA_EPSILON) {
    axes.push(
      ...firstEdges.map((edge) => new Vector3().crossVectors(firstNormal, edge)),
      ...secondEdges.map((edge) => new Vector3().crossVectors(secondNormal, edge)),
    )
  }
  const firstPoints = [first.a, first.b, first.c]
  const secondPoints = [second.a, second.b, second.c]
  for (const axis of axes) {
    if (axis.lengthSq() <= AREA_EPSILON) continue
    let firstMin = Infinity
    let firstMax = -Infinity
    let secondMin = Infinity
    let secondMax = -Infinity
    for (const point of firstPoints) {
      const projection = point.dot(axis)
      firstMin = Math.min(firstMin, projection)
      firstMax = Math.max(firstMax, projection)
    }
    for (const point of secondPoints) {
      const projection = point.dot(axis)
      secondMin = Math.min(secondMin, projection)
      secondMax = Math.max(secondMax, projection)
    }
    const tolerance = COORDINATE_EPSILON * Math.sqrt(axis.lengthSq())
    if (firstMax < secondMin - tolerance || secondMax < firstMin - tolerance) return false
  }
  return true
}

function addFaceIssue(
  issues: Map<number, Set<MeshIssueCode>>,
  faceIndex: number,
  code: MeshIssueCode,
) {
  const faceIssues = issues.get(faceIndex) ?? new Set<MeshIssueCode>()
  faceIssues.add(code)
  issues.set(faceIndex, faceIssues)
}

function getRepairSuggestions(
  validation: Pick<MeshValidation, 'boundaryEdges' | 'nonManifoldEdges' | 'nonManifoldVertices' |
    'duplicateFaces' | 'degenerateTriangles' | 'inconsistentEdges' | 'selfIntersections' |
    'connectedShells' | 'shellVolumes'>,
): MeshRepairSuggestion[] {
  const suggestions: MeshRepairSuggestion[] = []
  if (validation.duplicateFaces > 0) {
    suggestions.push({
      code: 'duplicate-faces',
      title: 'Review and remove duplicate faces',
      effect: 'Removing exact duplicate triangles from a repair copy can eliminate coincident surfaces.',
      limitations: 'Coincident faces may be intentional; removing one can expose a hole. Revalidate the repaired copy before export.',
    })
  }
  if (validation.degenerateTriangles > 0) {
    suggestions.push({
      code: 'degenerate-faces',
      title: 'Remove zero-area faces in a repair copy',
      effect: 'Removing collapsed or zero-area triangles can improve mesh processing and slicing.',
      limitations: 'Removal can create boundary edges or holes. Inspection never removes these faces; revalidate after an explicit repair.',
    })
  }
  if (validation.inconsistentEdges > 0 ||
    validation.shellVolumes?.some((shell) => shell.orientation === 'inward')) {
    suggestions.push({
      code: 'face-winding',
      title: 'Reorient connected faces',
      effect: 'A consistent orientation makes face normals and enclosed-volume interpretation reliable.',
      limitations: 'Automatic orientation is unreliable on open, non-manifold, intersecting, or non-orientable surfaces. Revalidate the repaired copy.',
    })
  }
  if (validation.boundaryEdges > 0) {
    suggestions.push({
      code: 'boundary-edges',
      title: 'Inspect and close open boundaries',
      effect: 'Filling intended holes can make a surface watertight.',
      limitations: 'Not every opening is accidental, and guessed caps can change shape or dimensions. Review the boundary before repairing.',
    })
  }
  if (validation.nonManifoldEdges > 0 || validation.nonManifoldVertices > 0) {
    suggestions.push({
      code: 'non-manifold-topology',
      title: 'Separate or rebuild non-manifold connections',
      effect: 'Repairing the affected edge or vertex fans can restore a surface with unambiguous face adjacency.',
      limitations: 'The correct split or weld depends on design intent; changing connectivity can open gaps or alter dimensions. Revalidate afterward.',
    })
  }
  if (validation.selfIntersections > 0) {
    suggestions.push({
      code: 'self-intersections',
      title: 'Resolve overlapping surface regions',
      effect: 'Editing or Boolean-unioning intersecting surfaces in a repair copy can remove internal overlaps.',
      limitations: 'Boolean operations may change details and bounds and can fail on open or non-manifold surfaces. Recheck dimensions and revalidate.',
    })
  }
  if (validation.shellVolumes?.some((shell) => shell.orientation === 'zero')) {
    suggestions.push({
      code: 'zero-volume-shells',
      title: 'Inspect zero-volume shells',
      effect: 'Check whether faces are collapsed, coplanar, or arranged so their signed volumes cancel.',
      limitations: 'There is no general automatic correction; rebuilding may be necessary. Confirm intended shape and revalidate.',
    })
  }
  if (validation.connectedShells > 1) {
    suggestions.push({
      code: 'disconnected-shells',
      title: 'Review the separate shells',
      effect: 'Separate valid shells can remain independent or be positioned/combined intentionally.',
      limitations: 'Disconnected shells are not automatically invalid and are supported by STL. Merging may alter topology or introduce intersections.',
    })
  }
  return suggestions
}

export function createDiagnosticOverlayGeometry(
  source: BufferGeometry,
  faceIndices: readonly number[],
): BufferGeometry | null {
  const position = source.getAttribute('position')
  if (!position || position.itemSize < 3) return null
  const index = source.getIndex()
  const faceCount = Math.floor((index?.count ?? position.count) / 3)
  const positions: number[] = []
  const uniqueFaces = new Set<number>()
  for (const faceIndex of faceIndices) {
    if (!Number.isInteger(faceIndex) || faceIndex < 0 || faceIndex >= faceCount ||
      uniqueFaces.has(faceIndex)) continue
    uniqueFaces.add(faceIndex)
    const trianglePositions: number[] = []
    let validFace = true
    for (let corner = 0; corner < 3; corner++) {
      const vertex = index ? index.getX(faceIndex * 3 + corner) : faceIndex * 3 + corner
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= position.count) {
        validFace = false
        break
      }
      const x = position.getX(vertex)
      const y = position.getY(vertex)
      const z = position.getZ(vertex)
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        validFace = false
        break
      }
      trianglePositions.push(x, y, z)
    }
    if (validFace) positions.push(...trianglePositions)
  }
  if (!positions.length) return null
  const overlay = new BufferGeometry()
  try {
    overlay.setAttribute('position', new Float32BufferAttribute(positions, 3))
    overlay.computeVertexNormals()
    return overlay
  } catch (error) {
    overlay.dispose()
    throw error
  }
}

export function validateMesh(geometry: BufferGeometry): MeshValidation {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const source = {
    sourceGeometry: geometry,
    sourcePositionVersion: getAttributeVersion(position),
    sourceIndexVersion: getAttributeVersion(index) ?? null,
  }
  if (!position || position.itemSize < 3) {
    return {
      valid: false,
      errors: ['The mesh has no valid 3D position attribute.'],
      boundaryEdges: 0,
      nonManifoldEdges: 0,
      duplicateFaces: 0,
      degenerateTriangles: 0,
      inconsistentEdges: 0,
      nonManifoldVertices: 0,
      selfIntersections: 0,
      connectedShells: 0,
      signedVolume: 0,
      faceIssues: [],
      shellVolumes: [],
      repairSuggestions: [],
      ...source,
    }
  }
  const vertexCount = index ? index.count : position.count
  const faceCount = Math.floor(vertexCount / 3)
  const trailingElements = vertexCount % 3
  const vertexId = new Array<number>(position.count)
  const canonicalVertices = new Map<string, number>()
  let nextId = 0
  let invalidCoordinates = 0
  for (let vertex = 0; vertex < position.count; vertex++) {
    const x = position.getX(vertex)
    const y = position.getY(vertex)
    const z = position.getZ(vertex)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      vertexId[vertex] = -1
      invalidCoordinates++
      continue
    }
    const key = coordinateKey(
      [x, y],
      z,
    )
    if (!canonicalVertices.has(key)) canonicalVertices.set(key, nextId++)
    vertexId[vertex] = canonicalVertices.get(key)!
  }

  const edgeUse = new Map<string, { count: number; direction: number; faces: number[]; vertices: [number, number] }>()
  const faces = new Map<string, number>()
  const componentParent = Array.from({ length: faceCount }, (_, face) => face)
  const findRoot = (face: number): number => {
    if (componentParent[face] !== face) componentParent[face] = findRoot(componentParent[face])
    return componentParent[face]
  }
  const unionFaces = (first: number, second: number) => {
    const firstRoot = findRoot(first)
    const secondRoot = findRoot(second)
    if (firstRoot !== secondRoot) componentParent[secondRoot] = firstRoot
  }
  const vertexFaces = new Map<number, Set<number>>()
  const triangles: Array<{
    face: number
    ids: number[]
    triangle: Triangle
    bounds: Box3
  }> = []
  let duplicateFaces = 0
  let degenerateTriangles = 0
  let inconsistentEdges = 0
  let signedVolume = 0
  let invalidIndices = 0
  let invalidFaces = 0
  const faceIssueMap = new Map<number, Set<MeshIssueCode>>()
  for (let face = 0; face < faceCount; face++) {
    const raw: Array<{ source: number; id: number; point: [number, number, number] }> = []
    let invalidIndex = false
    for (let corner = 0; corner < 3; corner++) {
      const source = index ? index.getX(face * 3 + corner) : face * 3 + corner
      if (!Number.isInteger(source) || source < 0 || source >= position.count) {
        invalidIndices++
        addFaceIssue(faceIssueMap, face, 'invalid-index')
        invalidIndex = true
        continue
      }
      raw.push({
        source,
        id: vertexId[source],
        point: [
          position.getX(source),
          position.getY(source),
          position.getZ(source),
        ],
      })
    }
    if (invalidIndex || raw.length !== 3) {
      invalidFaces++
      continue
    }
    if (raw.some(({ id }) => id < 0)) {
      addFaceIssue(faceIssueMap, face, 'invalid-coordinate')
      invalidFaces++
      continue
    }
    const idsForFace = raw.map(({ id }) => id)
    const faceKey = [...idsForFace].sort((a, b) => a - b).join(':')
    const previousFace = faces.get(faceKey)
    if (previousFace !== undefined) {
      duplicateFaces++
      addFaceIssue(faceIssueMap, previousFace, 'duplicate-face')
      addFaceIssue(faceIssueMap, face, 'duplicate-face')
    } else {
      faces.set(faceKey, face)
    }
    if (new Set(idsForFace).size < 3) {
      degenerateTriangles++
      addFaceIssue(faceIssueMap, face, 'degenerate-triangle')
      continue
    }

    const [a, b, c] = raw.map(({ point }) => point)
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ]
    const area2 = Math.hypot(normal[0], normal[1], normal[2])
    if (!Number.isFinite(area2) || area2 <= AREA_EPSILON) {
      degenerateTriangles++
      addFaceIssue(faceIssueMap, face, 'degenerate-triangle')
      continue
    }
    const triangle = new Triangle(
      new Vector3(...a),
      new Vector3(...b),
      new Vector3(...c),
    )
    triangles.push({
      face,
      ids: idsForFace,
      triangle,
      bounds: new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]),
    })
    for (const id of idsForFace) {
      const incidentFaces = vertexFaces.get(id) ?? new Set<number>()
      incidentFaces.add(face)
      vertexFaces.set(id, incidentFaces)
    }

    for (let edge = 0; edge < 3; edge++) {
      const from = idsForFace[edge]
      const to = idsForFace[(edge + 1) % 3]
      const key = from < to ? `${from}:${to}` : `${to}:${from}`
      const direction = from < to ? 1 : -1
      const use = edgeUse.get(key) ?? { count: 0, direction: 0, faces: [], vertices: [from, to] as [number, number] }
      if (use.count >= 1) unionFaces(use.faces[0], face)
      use.count++
      use.direction += direction
      use.faces.push(face)
      edgeUse.set(key, use)
    }
  }

  let boundaryEdges = 0
  let nonManifoldEdges = 0
  let inwardComponents = 0
  let zeroVolumeComponents = 0
  let nonManifoldVertices = 0
  let selfIntersections = 0
  const vertexFaceLinks = new Map<number, Map<number, Set<number>>>()
  for (const use of edgeUse.values()) {
    if (use.count === 1) {
      boundaryEdges++
      addFaceIssue(faceIssueMap, use.faces[0], 'boundary-edge')
    } else if (use.count > 2) {
      nonManifoldEdges++
      use.faces.forEach((face) => addFaceIssue(faceIssueMap, face, 'non-manifold-edge'))
    }
    if (use.count === 2) {
      const [firstFace, secondFace] = use.faces
      if (use.direction !== 0) {
        inconsistentEdges++
        addFaceIssue(faceIssueMap, firstFace, 'inconsistent-winding')
        addFaceIssue(faceIssueMap, secondFace, 'inconsistent-winding')
      }
      for (const vertex of use.vertices) {
        const faceLinks = vertexFaceLinks.get(vertex) ?? new Map<number, Set<number>>()
        for (const [face, neighbor] of [[firstFace, secondFace], [secondFace, firstFace]]) {
          const neighbors = faceLinks.get(face) ?? new Set<number>()
          neighbors.add(neighbor)
          faceLinks.set(face, neighbors)
        }
        vertexFaceLinks.set(vertex, faceLinks)
      }
    }
  }

  const groupedFaces = new Map<number, typeof triangles>()
  for (const record of triangles) {
    const root = findRoot(record.face)
    const shell = groupedFaces.get(root) ?? []
    shell.push(record)
    groupedFaces.set(root, shell)
  }
  const shellVolumes: MeshShellVolume[] = []
  for (const shell of [...groupedFaces.values()].sort((first, second) => first[0].face - second[0].face)) {
    const shellBounds = new Box3()
    shell.forEach(({ triangle }) => shellBounds.expandByPoint(triangle.a).expandByPoint(triangle.b).expandByPoint(triangle.c))
    const origin = shellBounds.getCenter(new Vector3())
    let volume = 0
    for (const { triangle } of shell) {
      const a = triangle.a.clone().sub(origin)
      const b = triangle.b.clone().sub(origin)
      const c = triangle.c.clone().sub(origin)
      volume += a.dot(new Vector3().crossVectors(b, c)) / 6
    }
    const size = shellBounds.getSize(new Vector3())
    const volumeTolerance = Math.max(
      1e-12,
      Math.max(size.x, size.y, size.z) ** 3 * Number.EPSILON * 32,
    )
    const orientation = volume > volumeTolerance
      ? 'outward'
      : volume < -volumeTolerance
        ? 'inward'
        : 'zero'
    const shellIndex = shellVolumes.length
    shellVolumes.push({
      shellIndex,
      faceCount: shell.length,
      signedVolume: volume,
      orientation,
    })
    signedVolume += volume
    if (orientation === 'inward') {
      inwardComponents++
      shell.forEach(({ face }) => addFaceIssue(faceIssueMap, face, 'inward-shell'))
    } else if (orientation === 'zero') {
      zeroVolumeComponents++
      shell.forEach(({ face }) => addFaceIssue(faceIssueMap, face, 'zero-volume-shell'))
    }
  }
  for (const [vertex, incidentFaces] of vertexFaces) {
    const links = vertexFaceLinks.get(vertex) ?? new Map<number, Set<number>>()
    const degrees = [...incidentFaces].map((face) => links.get(face)?.size ?? 0)
    const endpointCount = degrees.filter((degree) => degree === 1).length
    const degreePatternIsManifold = incidentFaces.size === 1 && degrees[0] === 0 ||
      degrees.every((degree) => degree === 2) ||
      endpointCount === 2 && degrees.every((degree) => degree === 1 || degree === 2)
    const visited = new Set<number>()
    const pending = [[...incidentFaces][0]]
    while (pending.length) {
      const face = pending.pop()!
      if (visited.has(face)) continue
      visited.add(face)
      pending.push(...(links.get(face) ?? []))
    }
    if (!degreePatternIsManifold || visited.size !== incidentFaces.size) {
      nonManifoldVertices++
      incidentFaces.forEach((face) => addFaceIssue(faceIssueMap, face, 'non-manifold-vertex'))
    }
  }

  triangles.sort((a, b) => a.bounds.min.x - b.bounds.min.x || a.bounds.min.y - b.bounds.min.y)
  const activeTriangles: typeof triangles = []
  for (const current of triangles) {
    for (let index = activeTriangles.length - 1; index >= 0; index--) {
      if (activeTriangles[index].bounds.max.x < current.bounds.min.x - COORDINATE_EPSILON) {
        activeTriangles.splice(index, 1)
      }
    }
    for (const candidate of activeTriangles) {
      if (!candidate.bounds.intersectsBox(current.bounds)) continue
      if (candidate.ids.some((id) => current.ids.includes(id))) continue
      if (trianglesIntersect(candidate.triangle, current.triangle)) {
        selfIntersections++
        addFaceIssue(faceIssueMap, candidate.face, 'self-intersection')
        addFaceIssue(faceIssueMap, current.face, 'self-intersection')
      }
    }
    activeTriangles.push(current)
  }
  const errors: string[] = []
  if (trailingElements) {
    errors.push(`${trailingElements} trailing index/vertex value${trailingElements === 1 ? '' : 's'} do not form a complete triangle.`)
  }
  if (invalidIndices) errors.push(`${invalidIndices} triangle index${invalidIndices === 1 ? '' : 'es'} reference an invalid vertex.`)
  if (invalidCoordinates) errors.push(`${invalidCoordinates} vertex${invalidCoordinates === 1 ? '' : 'es'} contain non-finite coordinates.`)
  if (invalidFaces) errors.push(`${invalidFaces} face${invalidFaces === 1 ? '' : 's'} could not be inspected because of invalid indices or coordinates.`)
  if (boundaryEdges) errors.push(`${boundaryEdges} boundary edge${boundaryEdges === 1 ? '' : 's'} have only one adjacent triangle.`)
  if (nonManifoldEdges) errors.push(`${nonManifoldEdges} non-manifold edge${nonManifoldEdges === 1 ? '' : 's'} have more than two adjacent triangles.`)
  if (duplicateFaces) errors.push(`${duplicateFaces} duplicate triangle face${duplicateFaces === 1 ? '' : 's'} were found.`)
  if (degenerateTriangles) errors.push(`${degenerateTriangles} zero-area or collapsed triangle${degenerateTriangles === 1 ? '' : 's'} were found.`)
  if (inconsistentEdges) errors.push(`${inconsistentEdges} shared edge${inconsistentEdges === 1 ? '' : 's'} have inconsistent face winding.`)
  if (nonManifoldVertices) errors.push(`${nonManifoldVertices} vertex${nonManifoldVertices === 1 ? '' : 'es'} has a disconnected or non-manifold triangle fan.`)
  if (selfIntersections) errors.push(`${selfIntersections} intersecting triangle pair${selfIntersections === 1 ? '' : 's'} were found.`)
  if (inwardComponents) errors.push(`${inwardComponents} disconnected shell${inwardComponents === 1 ? ' is' : 's are'} wound inward.`)
  if (zeroVolumeComponents) errors.push(`${zeroVolumeComponents} connected shell${zeroVolumeComponents === 1 ? ' has' : 's have'} zero enclosed volume.`)
  if (!Number.isFinite(signedVolume) || signedVolume <= 0) {
    errors.push(`The mesh has non-positive or zero signed volume (${Number.isFinite(signedVolume) ? signedVolume.toPrecision(5) : 'invalid'} mm³).`)
  }
  const validation: MeshValidation = {
    valid: errors.length === 0,
    errors,
    boundaryEdges,
    nonManifoldEdges,
    duplicateFaces,
    degenerateTriangles,
    inconsistentEdges,
    nonManifoldVertices,
    selfIntersections,
    connectedShells: shellVolumes.length,
    signedVolume,
    faceIssues: [...faceIssueMap]
      .sort(([first], [second]) => first - second)
      .map(([faceIndex, issues]) => ({ faceIndex, issues: [...issues] })),
    shellVolumes,
    invalidCoordinates,
    invalidIndices,
    sourceGeometry: geometry,
    sourcePositionVersion: getAttributeVersion(position),
    sourceIndexVersion: getAttributeVersion(index) ?? null,
  }
  validation.repairSuggestions = getRepairSuggestions(validation)
  return validation
}

function generateModelInternal(
  contours: Point[][],
  requestedDimensions: ModelDimensions,
  options: ModelGenerationOptions = {},
): GeneratedModel {
  const unitToMm: Record<GeometryUnit, number> = { mm: 1, cm: 10, m: 1000 }
  const units = options.units ?? 'mm'
  const unitScale = unitToMm[units]
  if (!unitScale) throw new PipelineError('dimension-validation', 'INVALID_DIMENSION_UNIT', 'Choose millimeters, centimeters, or meters for the model dimensions.', `Unsupported geometry unit: ${String(units)}.`)
  const dimensions = {
    length: requestedDimensions.length * unitScale,
    width: requestedDimensions.width * unitScale,
    height: requestedDimensions.height * unitScale,
  }
  if (Object.values(dimensions).some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new PipelineError(
      'dimension-validation',
      'INVALID_MODEL_DIMENSIONS',
      'Enter a positive length, width, and thickness before generating the model.',
      'Length, width, and extrusion height must all be greater than zero.',
    )
  }
  if (Object.values(dimensions).some((value) => value > 1e6)) {
    throw new PipelineError(
      'dimension-validation',
      'MODEL_DIMENSIONS_TOO_LARGE',
      'These dimensions are too large to convert reliably. Reduce the size and try again.',
      'Model dimensions exceeded the geometry generator limit of 1,000,000 mm.',
    )
  }

  let classified: Contour[]
  try {
    classified = classifyContours(contours)
  } catch (error) {
    throw wrapPipelineError(
      'contour-validation',
      error,
      'The detected outline is invalid or touching itself. Adjust the image threshold or simplify the silhouette.',
      'CONTOUR_VALIDATION_FAILED',
    )
  }
  const bounds = getContourBounds(classified.map(({ points }) => points))
  const sourceWidth = bounds.maxX - bounds.minX
  const sourceHeight = bounds.maxY - bounds.minY
  if (sourceWidth < 1 || sourceHeight < 1) {
    throw new PipelineError(
      'contour-validation',
      'SILHOUETTE_TOO_SMALL',
      'The detected silhouette is too small to create a model. Use a larger or clearer subject.',
      `Source silhouette bounds are only ${sourceWidth} by ${sourceHeight} pixels.`,
    )
  }
  const shapeScaleX = dimensions.length / sourceWidth
  const shapeScaleY = dimensions.width / sourceHeight
  const pointToModel = (point: Point): Point => {
    const [x, y] = point
    // Image coordinates have a top-left origin and downward Y; model space is
    // centered with upward Y. Scale into the normalized millimeter space.
    return [
      (x - bounds.minX) * shapeScaleX - dimensions.length / 2,
      (bounds.maxY - y) * shapeScaleY - dimensions.width / 2,
    ]
  }

  const positions: number[] = []
  const indices: number[] = []
  const vertices = new Map<string, number>()
  const getVertex = (point: Point, z: number) => {
    const key = coordinateKey(point, z)
    const existing = vertices.get(key)
    if (existing !== undefined) return existing
    const vertex = positions.length / 3
    positions.push(point[0], point[1], z)
    vertices.set(key, vertex)
    return vertex
  }
  const appendFace = (a: number, b: number, c: number, reverse = false) => {
    if (reverse) indices.push(a, c, b)
    else indices.push(a, b, c)
  }
  const outerIndexes = classified
    .map((contour, index) => ({ contour, index }))
    .filter(({ contour }) => contour.depth % 2 === 0)

  for (const { contour: outer, index: outerIndex } of outerIndexes) {
    const holeContours = classified.filter((contour) => contour.parent === outerIndex && contour.depth % 2 === 1)
    const outerPoints = ensureWinding(outer.points.map(pointToModel), true)
    const holePoints = holeContours.map((hole) => ensureWinding(hole.points.map(pointToModel), false))
    const flattened = [outerPoints, ...holePoints].flat()
    const triangulate = () => {
      const vectors = flattened.map(([x, y]) => new Vector2(x, y))
      let offset = outerPoints.length
      const holes = holePoints.map((hole) => {
        const ring = vectors.slice(offset, offset + hole.length)
        offset += hole.length
        return ring
      })
      return ShapeUtils.triangulateShape(vectors.slice(0, outerPoints.length), holes)
    }
    // Earcut can emit zero-area ears when a diagonal passes through a contour vertex.
    let faces: number[][]
    try {
      faces = triangulate()
    } catch (error) {
      throw wrapPipelineError(
        'polygon-triangulation',
        error,
        `The outline in region ${outerIndex + 1} could not be triangulated. Simplify narrow details or adjust the threshold.`,
        'POLYGON_TRIANGULATION_FAILED',
      )
    }
    const jitter = Math.max(1e-5, Math.max(dimensions.length, dimensions.width) * 1e-7)
    for (let attempt = 0; attempt < 4; attempt++) {
      const collinearFaces = faces.filter(([a, b, c]) =>
        Math.abs(orient(flattened[a], flattened[b], flattened[c])) <= AREA_EPSILON)
      if (!collinearFaces.length) break
      const nudges = new Map<number, Point>()
      for (const [a, b, c] of collinearFaces) {
        const points = [a, b, c]
        let longest: [number, number] = [a, b]
        let longestDistance = -1
        for (let first = 0; first < 3; first++) {
          for (let second = first + 1; second < 3; second++) {
            const start = flattened[points[first]]
            const end = flattened[points[second]]
            const distance = (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2
            if (distance > longestDistance) {
              longestDistance = distance
              longest = [points[first], points[second]]
            }
          }
        }
        const middleIndex = points.find((point) => point !== longest[0] && point !== longest[1])!
        const start = flattened[longest[0]]
        const end = flattened[longest[1]]
        const dx = end[0] - start[0]
        const dy = end[1] - start[1]
        const length = Math.sqrt(longestDistance)
        if (length <= COORDINATE_EPSILON) continue
        if (!nudges.has(middleIndex)) {
          const direction = middleIndex % 2 === 0 ? 1 : -1
          nudges.set(middleIndex, [
            -(dy / length) * jitter * direction,
            (dx / length) * jitter * direction,
          ])
        }
      }
      if (!nudges.size) break
      for (const [index, [dx, dy]] of nudges) {
        flattened[index][0] += dx
        flattened[index][1] += dy
      }
      try {
        faces = triangulate()
      } catch (error) {
        throw wrapPipelineError(
          'polygon-triangulation',
          error,
          `The outline in region ${outerIndex + 1} could not be triangulated. Simplify narrow details or adjust the threshold.`,
          'POLYGON_TRIANGULATION_FAILED',
        )
      }
    }
    if (!faces.length) {
      throw new PipelineError(
        'polygon-triangulation',
        'EMPTY_TRIANGULATION',
        `The outline in region ${outerIndex + 1} could not be triangulated. Simplify narrow details or adjust the threshold.`,
        `ShapeUtils returned no triangles for outer contour ${outerIndex + 1}.`,
      )
    }
    if (faces.some(([a, b, c]) =>
      Math.abs(orient(flattened[a], flattened[b], flattened[c])) <= AREA_EPSILON)) {
      throw new PipelineError(
        'polygon-triangulation',
        'COLLINEAR_TRIANGULATION',
        `The outline in region ${outerIndex + 1} contains details too narrow to triangulate safely. Simplify that region and retry.`,
        `Near-collinear cap triangles remained after four deterministic triangulation attempts for contour ${outerIndex + 1}.`,
      )
    }
    const lower = flattened.map((point) => getVertex(point, -dimensions.height / 2))
    const upper = flattened.map((point) => getVertex(point, dimensions.height / 2))
    for (const [a, b, c] of faces) {
      const pA = flattened[a]
      const pB = flattened[b]
      const pC = flattened[c]
      const reverse = orient(pA, pB, pC) < 0
      const triangle = [a, b, c]
      const boundary = [a]
      // Split cap edges at outline vertices so side walls cannot form T-junctions.
      for (let edge = 0; edge < 3; edge++) {
        const startIndex = triangle[edge]
        const endIndex = triangle[(edge + 1) % 3]
        const start = flattened[startIndex]
        const end = flattened[endIndex]
        const dx = end[0] - start[0]
        const dy = end[1] - start[1]
        const lengthSquared = dx * dx + dy * dy
        const pointsOnEdge = flattened
          .map((point, index) => {
            if (index === startIndex || index === endIndex) return null
            const projection = ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared
            const distance = Math.abs(dx * (point[1] - start[1]) - dy * (point[0] - start[0]))
            if (projection <= COORDINATE_EPSILON || projection >= 1 - COORDINATE_EPSILON ||
              distance > COORDINATE_EPSILON * Math.max(1, Math.sqrt(lengthSquared))) return null
            return { index, projection }
          })
          .filter((point): point is { index: number; projection: number } => point !== null)
          .sort((first, second) => first.projection - second.projection)
        boundary.push(...pointsOnEdge.map(({ index }) => index), endIndex)
      }
      boundary.pop()
      if (boundary.length === 3) {
        appendFace(upper[a], upper[b], upper[c], reverse)
        appendFace(lower[a], lower[b], lower[c], !reverse)
        continue
      }
      const center: Point = [
        (pA[0] + pB[0] + pC[0]) / 3,
        (pA[1] + pB[1] + pC[1]) / 3,
      ]
      const upperCenter = getVertex(center, dimensions.height / 2)
      const lowerCenter = getVertex(center, -dimensions.height / 2)
      for (let edge = 0; edge < boundary.length; edge++) {
        const current = boundary[edge]
        const next = boundary[(edge + 1) % boundary.length]
        appendFace(upperCenter, upper[current], upper[next], reverse)
        appendFace(lowerCenter, lower[current], lower[next], !reverse)
      }
    }

    let offset = 0
    for (let ringIndex = 0; ringIndex < [outerPoints, ...holePoints].length; ringIndex++) {
      const ring = [outerPoints, ...holePoints][ringIndex]
      for (let edge = 0; edge < ring.length; edge++) {
        const current = offset + edge
        const next = offset + (edge + 1) % ring.length
        appendFace(lower[current], lower[next], upper[next])
        appendFace(lower[current], upper[next], upper[current])
      }
      offset += ring.length
    }
  }

  const geometry = new BufferGeometry()
  try {
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    const validation = validateMesh(geometry)
    const actualBounds = geometry.boundingBox
    const dimensionMismatch = actualBounds && ([
      actualBounds.max.x - actualBounds.min.x,
      actualBounds.max.y - actualBounds.min.y,
      actualBounds.max.z - actualBounds.min.z,
    ] as const).some((actual, index) => {
      const requested = [dimensions.length, dimensions.width, dimensions.height][index]
      return Math.abs(actual - requested) > Math.max(1e-4, requested * 1e-5)
    })
    if (dimensionMismatch) {
      throw new PipelineError(
        'geometry-bounds',
        'GENERATED_BOUNDS_MISMATCH',
        'The generated model dimensions did not match the requested size. Check the dimensions and regenerate.',
        `Requested bounds ${dimensions.length} × ${dimensions.width} × ${dimensions.height} mm; generated bounds did not match within tolerance.`,
      )
    }
    if (!validation.valid) {
      throw new PipelineError(
        'mesh-validation',
        'MESH_VALIDATION_FAILED',
        `The generated 3D model did not pass printability checks: ${validation.errors.join(' ')} Adjust the outline or dimensions and regenerate.`,
        `Mesh validation rejected ${indices.length / 3} triangles: ${validation.errors.join(' ')}`,
      )
    }
    return {
      geometry,
      triangleCount: indices.length / 3,
      dimensions: { ...dimensions },
      validation,
    }
  } catch (error) {
    geometry.dispose()
    throw error
  }
}

export function generateModel(
  contours: Point[][],
  dimensions: ModelDimensions,
  options: ModelGenerationOptions = {},
): GeneratedModel {
  try {
    return generateModelInternal(contours, dimensions, options)
  } catch (error) {
    throw wrapPipelineError(
      'geometry-extrusion',
      error,
      'The silhouette could not be converted into a 3D model. Review the outline and dimensions, then try again.',
      'GEOMETRY_GENERATION_FAILED',
    )
  }
}

export function generateProfileModel(
  contours: Point[][],
  dimensions: ModelDimensions,
  profile: ProfileOptions,
): GeneratedModel {
  try {
    if (Object.values(dimensions).some((value) => !Number.isFinite(value) || value <= 0 || value > 2000)) {
      throw new PipelineError(
        'dimension-validation',
        'INVALID_PROFILE_DIMENSIONS',
        'Enter length, width, and thickness between 0 and 2,000 mm.',
        `Invalid multi-view dimensions: ${JSON.stringify(dimensions)}`,
      )
    }
    if (!Number.isFinite(profile.rounding) || profile.rounding < 0 ||
      !Number.isFinite(profile.taper) || Math.abs(profile.taper) > 0.3 ||
      1 - Math.abs(profile.taper) <= 0) {
      throw new PipelineError(
        'dimension-validation',
        'INVALID_PROFILE_SETTINGS',
        'Choose an edge rounding from 0 to 10 mm and taper from -30% to 30%.',
        `Invalid profile settings: ${JSON.stringify(profile)}`,
      )
    }
    const classified = classifyContours(contours)
    const bounds = getContourBounds(classified.map(({ points }) => points))
    const sourceWidth = bounds.maxX - bounds.minX
    const sourceHeight = bounds.maxY - bounds.minY
    if (sourceWidth < 1 || sourceHeight < 1) throw new Error('The selected view has no usable silhouette area.')
    const pointToModel = ([x, y]: Point): Point => [
      (x - bounds.minX) * dimensions.length / sourceWidth - dimensions.length / 2,
      (bounds.maxY - y) * dimensions.width / sourceHeight - dimensions.width / 2,
    ]
    const profileContours = classified.map((contour) =>
      ensureWinding(contour.points.map(pointToModel), contour.depth % 2 === 0))
    const shapes: Shape[] = []
    for (let index = 0; index < classified.length; index++) {
      const contour = classified[index]
      if (contour.depth % 2 !== 0) continue
      const outer = profileContours[index]
      const shape = new Shape()
      shape.moveTo(outer[0][0], outer[0][1])
      outer.slice(1).forEach(([x, y]) => shape.lineTo(x, y))
      shape.closePath()
      for (let holeIndex = 0; holeIndex < classified.length; holeIndex++) {
        const hole = classified[holeIndex]
        if (hole.parent !== index || hole.depth % 2 !== 1) continue
        const points = profileContours[holeIndex]
        const path = new Path()
        path.moveTo(points[0][0], points[0][1])
        points.slice(1).forEach(([x, y]) => path.lineTo(x, y))
        path.closePath()
        shape.holes.push(path)
      }
      shapes.push(shape)
    }

    const clearanceLimit = getProfileClearance(profileContours) / 2
    const requestedRounding = Math.min(
      profile.rounding,
      dimensions.height / 4,
      dimensions.length / 8,
      dimensions.width / 8,
      clearanceLimit,
    )
    const buildCandidate = (rounding: number) => {
      const extrusionDepth = dimensions.height - rounding * 2
      if (!Number.isFinite(extrusionDepth) || extrusionDepth <= 0) {
        throw new Error('The requested rounding leaves no positive extrusion depth.')
      }
      const extrusions: ExtrudeGeometry[] = []
      let geometry: BufferGeometry | null = null
      try {
        for (const shape of shapes) {
          extrusions.push(new ExtrudeGeometry(shape, {
            depth: extrusionDepth,
            bevelEnabled: rounding > 0,
            bevelSegments: rounding > 0 ? 3 : 0,
            bevelSize: rounding,
            bevelThickness: rounding,
            curveSegments: 8,
          }))
        }
        const positions: number[] = []
        let minZ = Infinity
        let maxZ = -Infinity
        for (const extrusion of extrusions) {
          const position = extrusion.getAttribute('position')
          for (let vertex = 0; vertex < position.count; vertex++) {
            const z = position.getZ(vertex)
            minZ = Math.min(minZ, z)
            maxZ = Math.max(maxZ, z)
          }
        }
        if (!Number.isFinite(minZ) || maxZ <= minZ) {
          throw new Error('The selected views did not produce a usable solid profile.')
        }
        const zRange = maxZ - minZ
        for (const extrusion of extrusions) {
          const position = extrusion.getAttribute('position')
          for (let vertex = 0; vertex < position.count; vertex++) {
            const z = position.getZ(vertex)
            const normalizedZ = (z - minZ) / zRange
            const taperScale = 1 + profile.taper * (normalizedZ * 2 - 1)
            positions.push(
              position.getX(vertex) * taperScale,
              position.getY(vertex) * taperScale,
              (normalizedZ - 0.5) * dimensions.height,
            )
          }
        }

        geometry = new BufferGeometry()
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
        geometry.computeBoundingBox()
        if (!geometry.boundingBox) throw new Error('The multi-view profile has no measurable bounds.')
        const size = geometry.boundingBox.getSize(new Vector3())
        if (size.x <= 0 || size.y <= 0 || size.z <= 0) {
          throw new Error('The multi-view profile collapsed during scaling.')
        }
        const center = geometry.boundingBox.getCenter(new Vector3())
        const position = geometry.getAttribute('position')
        for (let vertex = 0; vertex < position.count; vertex++) {
          position.setXYZ(
            vertex,
            (position.getX(vertex) - center.x) * dimensions.length / size.x,
            (position.getY(vertex) - center.y) * dimensions.width / size.y,
            position.getZ(vertex),
          )
        }
        geometry.computeVertexNormals()
        geometry.computeBoundingBox()
        return { geometry, triangleCount: positions.length / 9, validation: validateMesh(geometry) }
      } catch (error) {
        geometry?.dispose()
        throw error
      } finally {
        extrusions.forEach((extrusion) => extrusion.dispose())
      }
    }

    let effectiveRounding = requestedRounding
    let candidate = buildCandidate(effectiveRounding)
    while (!candidate.validation.valid && effectiveRounding > 0) {
      candidate.geometry.dispose()
      effectiveRounding = effectiveRounding <= 0.02 ? 0 : effectiveRounding / 2
      candidate = buildCandidate(effectiveRounding)
    }
    if (!candidate.validation.valid) {
      candidate.geometry.dispose()
      throw new PipelineError(
        'mesh-validation',
        'PROFILE_MESH_VALIDATION_FAILED',
        `The rounded profile did not pass printability checks: ${candidate.validation.errors.join(' ')}`,
        `Profile mesh validation rejected ${candidate.triangleCount} triangles: ${candidate.validation.errors.join(' ')}`,
      )
    }
    const warnings: string[] = []
    if (effectiveRounding < profile.rounding) {
      const reportedRounding = effectiveRounding < 0.01
        ? effectiveRounding.toPrecision(2)
        : effectiveRounding.toFixed(2)
      warnings.push(`Edge rounding was reduced to ${reportedRounding} mm to preserve narrow contour clearances and avoid invalid bevel topology. The resulting mesh passed full printability validation.`)
    }
    if (candidate.validation.connectedShells > 1) {
      warnings.push(`The outline produced ${candidate.validation.connectedShells} disconnected solid components. STL keeps them separate; use local AI on a cropped view or clean the outline to create one continuous body.`)
    }
    return {
      geometry: candidate.geometry,
      triangleCount: candidate.triangleCount,
      dimensions: { ...dimensions },
      validation: candidate.validation,
      warnings,
    }
  } catch (error) {
    throw wrapPipelineError(
      'geometry-extrusion',
      error,
      'The selected views could not be converted into a printable profile. Review the outline, rounding, and taper settings.',
      'PROFILE_GEOMETRY_GENERATION_FAILED',
    )
  }
}
