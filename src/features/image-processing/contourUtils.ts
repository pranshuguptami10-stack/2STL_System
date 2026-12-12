/**
 * Contour Bounding Box Calculation with Normalization
 * Computes bounding box and bounds stats for extracted contours.
 */
export function getContourBounds(contours: Point[][]): {
  minX: number
  maxX: number
  minY: number
  maxY: number
  width: number
  height: number
  normalized: Point[][]
} {
  if (!contours || contours.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, normalized: [] }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  for (const contour of contours) {
    for (const [x, y] of contour) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  const width = Math.max(1, maxX - minX)
  const height = Math.max(1, maxY - minY)

  // Normalize contours relative to bounding box (0-1 range)
  const normalized = contours.map((contour) =>
    contour.map(([x, y]): Point => [
      Number(((x - minX) / width).toFixed(4)),
      Number(((y - minY) / height).toFixed(4))
    ])
  )

  return { minX, maxX, minY, maxY, width, height, normalized }
}

/**
 * Douglas-Peucker Polygon Simplification for Performance
 */
export function douglasPeuckerSimplify(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points

  let maxDistance = 0
  let index = 0
  const end = points.length - 1

  const [startX, startY] = points[0]
  const [endX, endY] = points[end]

  for (let i = 1; i < end; i++) {
    const [x, y] = points[i]
    // Perpendicular distance from point to line segment (start -> end)
    const numerator = Math.abs((endY - startY) * x - (endX - startX) * y + endX * startY - endY * startX)
    const denominator = Math.sqrt((endY - startY) ** 2 + (endX - startX) ** 2)
    const distance = denominator === 0 ? Math.hypot(x - startX, y - startY) : numerator / denominator

    if (distance > maxDistance) {
      maxDistance = distance
      index = i
    }
  }

  if (maxDistance > tolerance) {
    const firstSegment = douglasPeuckerSimplify(points.slice(0, index + 1), tolerance)
    const secondSegment = douglasPeuckerSimplify(points.slice(index), tolerance)
    return firstSegment.slice(0, -1).concat(secondSegment)
  }

  return [points[0], points[end]]
}
