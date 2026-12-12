# Geometry and exports

The root browser converter creates an extruded solid from a reviewed 2D silhouette. It is designed for printable silhouette models; it does not infer hidden depth from a single image or merge multiple views into a volumetric scan.

## Silhouette model

`generateModel(contours, dimensions, options?)` normalizes duplicate closing/consecutive points and redundant collinear points, rejects invalid or degenerate contours and touching/intersecting boundaries, then determines the smallest containing parent independent of contour order or winding. It maps the combined image-space silhouette (whose Y axis points downward) to centered model space, triangulates caps (including holes), builds consistently oriented side walls, and extrudes symmetrically around Z=0. Dimensions and generated coordinates are positive-size millimeters by default; `options.units` can be set to `'mm'`, `'cm'`, or `'m'` for the supplied dimensions, while returned dimensions, bounds, and exports remain in millimeters.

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

The root viewer's inspection toolbar provides independent wireframe overlay, neutral clay matcap, and bounding-box dimension controls. The clay material helps reveal surface bumps without image colors. All of these are viewer-only and do not change exported geometry.

The separate mesh worker's `process_for_printing()` repairs a copy, normalizes it, then measures the final X/Y/Z bounds in millimeters. Normalization centers X/Y, places the lowest Z at zero, and scales the longest side to 100 mm. This worker normalization does not affect exports from the root browser converter.

## Worker printability checks

`POST /inspect` accepts a GLB and returns `dimensionsMm`, `polygonCount`, `watertight`, and a `printabilityWarnings` array. Repair removes duplicate and degenerate faces, welds close vertices, fills supported small holes, and corrects face winding and outward orientation.

Warnings report remaining boundary or non-manifold edges. Thin-wall detection samples 128 surface points and flags measurements below 1 mm. This is a general-purpose estimate, not a material-specific guarantee; it requires the worker's `rtree` spatial-index dependency. OBJ/STL export routes continue to reject meshes that remain non-watertight after repair.

## Regression guidance

Add focused geometry regressions in [`tests/features/modeling/geometry.test.ts`](../tests/features/modeling/geometry.test.ts). For a valid solid, check edge incidence, degenerates, duplicate faces, winding, positive volume, and expected bounds. Invalid input should fail with a specific validation error rather than weakening export checks.
