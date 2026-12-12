# Geometry and exports

The root browser converter creates an extruded solid from a reviewed 2D silhouette. It is designed for printable silhouette models; it does not infer hidden depth from a single image or merge multiple views into a volumetric scan.

## Silhouette model

`generateModel(contours, dimensions, options?)` normalizes duplicate closing/consecutive points and redundant collinear points, rejects invalid or degenerate contours and touching/intersecting boundaries, then determines the smallest containing parent independent of contour order or winding. It maps the combined image-space silhouette (whose Y axis points downward) to centered model space, triangulates caps (including holes), builds consistently oriented side walls, and extrudes symmetrically around Z=0. Dimensions and generated coordinates are positive-size millimeters by default; `options.units` can be set to `'mm'`, `'cm'`, or `'m'` for the supplied dimensions, while returned dimensions, bounds, and exports remain in millimeters.

## Guided profile model

`generateProfileModel` is a single-footprint approximation. It builds Three.js extrusions for outer contours and holes, caps edge rounding by the model dimensions and the closest opposing contour clearance, then runs the same mesh validation. A reduced rounding value is reported in `warnings`; intersections trigger further retries with smaller bevels down to zero. Zero and sub-millimeter dimensions are handled without imposing an unrelated minimum extrusion depth. Final bounds are recentered and normalized to the requested dimensions before validation.

Taper scales each XY section linearly about the model Z axis by `1 + taper * (2z / height)`, where `z` is measured from the centered model mid-plane. Positive taper widens toward the top (+Z); negative taper widens toward the bottom (-Z). The transform stays positive for all supported values (±0.3), after which the mesh is normalized to the requested overall X/Y/Z bounds and validated. Dimensions used by `generateProfileModel` are millimeters.

The multi-view panel can calibrate each reference with a shared orthographic scale in mm/pixel, the image location of the model origin, and an optional horizontal mirror. Image-up maps to +Z for front/back/left/right and +Y for top; role-specific horizontal directions map into canonical model axes. The panel displays each calibrated image frame's canonical coordinate bounds and flags missing image metadata, invalid calibration, and scale mismatches beyond 0.1%. Calibration is reference metadata only: it is not persisted in projects, does not alter model dimensions, and does not fuse views. The selected view alone is processed as the profile footprint; other calibrated references are not used to infer hidden depth.

## Validation guarantees

`validateMesh` is inspection-only and does not change the supplied `BufferGeometry`. It checks:

- Each undirected edge belongs to exactly two faces with opposing directions.
- Faces are not duplicated, collapsed, or zero-area.
- Components, per-vertex triangle fans, shell winding, and per-shell plus total signed volume are reported.
- Triangle intersections are checked after a bounding-box sweep.
- Final bounds match the requested X/Y/Z dimensions within floating-point tolerance.

Degenerate faces are reported by original face index and excluded from edge-incidence, shell-volume, and triangle-intersection calculations; the remaining faces are still inspected. Connected shells are edge-connected groups of non-degenerate faces. Per-shell records use zero-based shell indexes and report each shell's signed volume and orientation; `signedVolume` is their total. The degenerate faces are never removed during validation. Repairs are suggestions only: any explicit repair must be performed on a separate copy and fully revalidated before export. Face-level issues can be highlighted in a separate, disposable viewer overlay; this overlay never changes the source geometry or exports. Validation data is only displayed against the geometry instance and attribute versions from which it was produced.

Only validated geometry can be exported. Multiple disconnected valid shells remain exportable and are reported because STL keeps them as separate solids. Common repair guidance explains expected effects and limitations; no repair is automatically applied.

## Units and file formats

The browser exporter serializes the actual validated Three.js geometry to STL or OBJ. Coordinates are in millimeters; STL itself does not carry unit metadata, so slicers should interpret it as millimeters. The optional color overlay is a viewer-only plane and is not included in exports.

The root viewer's inspection toolbar provides independent wireframe overlay, neutral clay matcap, and bounding-box dimension controls. The clay material helps reveal surface bumps without image colors. All of these are viewer-only and do not change exported geometry.

The separate mesh worker's `process_for_printing()` repairs a copy, normalizes it, then measures the final X/Y/Z bounds in millimeters. Normalization centers X/Y, places the lowest Z at zero, and scales the longest side to 100 mm. This worker normalization does not affect exports from the root browser converter.

## Worker printability checks

`POST /inspect` accepts a GLB and returns `dimensionsMm`, `polygonCount`, `watertight`, and a `printabilityWarnings` array. Repair removes duplicate and degenerate faces, welds close vertices, fills supported small holes, and corrects face winding and outward orientation.

Warnings report remaining boundary or non-manifold edges. Thin-wall detection samples 128 surface points and flags measurements below 1 mm. This is a general-purpose estimate, not a material-specific guarantee; it requires the worker's `rtree` spatial-index dependency. OBJ/STL export routes continue to reject meshes that remain non-watertight after repair.

## Regression guidance

Add focused geometry regressions in [`tests/features/modeling/geometry.test.ts`](../tests/features/modeling/geometry.test.ts). For a valid solid, check edge incidence, degenerates, duplicate faces, winding, positive volume, and expected bounds. Invalid input should fail with a specific validation error rather than weakening export checks.
