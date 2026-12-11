# Image2Print Application - Step-by-Step Procedure

## Overview
Image2Print is a browser-based 3D workshop that converts 2D images into 3D printable models (STL/OBJ format), running entirely on the client device with optional S3 artifact storage for backend jobs.

## Step-Based Procedure

1. User navigates to the landing page at the home route
2. User clicks "Start creating" or uploads a PNG/JPG/JPEG/WebP image (max 15 MB)
3. Image is displayed in the workspace with upload zone UI
4. User adjusts image settings: brightness, contrast, threshold, foreground polarity, crop edges, noise cleanup
5. User selects build method: "Silhouette" (simple extrusion) or "Multi-view profile" (rounded/tapered with multiple views)
6. If "Multi-view profile" is selected, user adds orthographic view references (front, right, back, left, top)
7. User sets model dimensions: length, width, thickness in mm or cm with overall scale percentage
8. User enables "Maintain aspect ratio" toggle if desired
9. User reviews the prepared silhouette preview (contour outline with stats)
10. User approves the silhouette for 3D generation (checks "Approve silhouette for 3D")
11. User clicks "Create 3D model" button to generate the solid geometry
12. Model is validated for printability (watertight, non-manifold edges, volume, orientation)
13. If validation passes, model appears in the 3D viewer with stats (dimensions, triangle count)
14. User can show/hide source-image texture on the top face (viewer-only, not in STL)
15. User clicks "Download STL" or "Export OBJ" to generate the model file
16. Exporter creates a downloadable blob with proper filename based on project name
17. User can save the current project to local browser storage (recent projects library)
18. Saved projects can be opened later to resume work, preserving all settings and state
19. (Backend) Job can be submitted to API with preset (game_asset, 3d_print) for cloud processing
20. E2E test script monitors job status transitions: queued → generating → converting → ready
21. Once ready, artifacts are verified: glbUrl, fbxUrl, objUrl, stlUrl all return HTTP 200
22. Artifact sizes are validated and confirmed positive
23. User receives confirmation of successful job completion with all required assets

## Key Technical Flow

- **Image Processing**: threshold/AI segmentation separates foreground from background, extracts contours
- **3D Generation**: contours are extruded (silhouette) or profiled (multi-view) into solid geometry
- **Mesh Validation**: validates watertightness, non-manifold edges, volume, orientation, and dimension accuracy
- **Export**: STL (binary) or OBJ format with proper normals and bounding box
- **Storage**: Local browser storage for projects; optional S3 presigned URLs for backend job artifacts
- **Build Methods**: Silhouette extrusion vs Multi-view profile with edge rounding and taper controls