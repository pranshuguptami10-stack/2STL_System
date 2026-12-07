# Geometry and exports

The root browser converter creates an extruded solid from a reviewed 2D silhouette. It is designed for printable silhouette models; it does not infer hidden depth from a single image or merge multiple views into a volumetric scan.

## Silhouette model

`generateModel(contours, dimensions)` validates contour winding and nesting, rejects invalid or touching boundaries, maps the combined silhouette to requested X/Y dimensions, triangulates caps (including holes), builds side walls, and extrudes symmetrically around Z=0. Dimensions are positive millimeters.

## Guided profile model

`generateProfileModel` is a single-footprint approximation. It builds Three.js extrusions for outer contours and holes, applies the requested rounding and taper, normalizes final dimensions, then runs the same mesh validation. If beveling causes intersections, it retries with smaller bevels down to zero. It never bypasses validation or changes final dimensions to force a result.

## Validation guarantees

`validateMesh` checks:

- Each undirected edge belongs to exactly two faces with opposing directions.
- Faces are not duplicated, collapsed, or zero-area.
- Components, per-vertex triangle fans, shell winding, and signed volume are valid.
- Triangle intersections are checked after a bounding-box sweep.
- Final bounds match the requested X/Y/Z dimensions within floating-point tolerance.

Only validated geometry can be exported. Multiple disconnected valid shells remain exportable and are reported because STL keeps them as separate solids.

## Units and file formats

The browser exporter serializes the actual validated Three.js geometry to STL or OBJ. Coordinates are in millimeters; STL itself does not carry unit metadata, so slicers should interpret it as millimeters. The optional color overlay is a viewer-only plane and is not included in exports.

The separate mesh worker has a `normalize_for_printing()` helper that returns a copy, centers the X/Y bounds at zero, moves the lowest Z vertex to zero, and uniformly scales the longest bound to 100 mm. It is not applied automatically to browser exports or worker HTTP routes.

## Regression guidance

Add focused geometry regressions in [`tests/features/modeling/geometry.test.ts`](../tests/features/modeling/geometry.test.ts). For a valid solid, check edge incidence, degenerates, duplicate faces, winding, positive volume, and expected bounds. Invalid input should fail with a specific validation error rather than weakening export checks.
