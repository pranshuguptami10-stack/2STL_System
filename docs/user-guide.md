# Image2Print User Guide

Image2Print turns a flat image into a dimensioned 3D model in your browser. It prepares a silhouette, extrudes that footprint, previews the result, and exports STL or OBJ.

## Create a model

1. Upload a PNG, JPEG, or WebP image no larger than 15 MB. High-contrast subjects work best.
2. Adjust threshold, foreground polarity, and cleanup, or request local AI segmentation. The AI model downloads on demand and may take time to load on a CPU. Your image pixels are processed in the browser.
3. Inspect the black-and-white prepared silhouette. White regions become solid and black regions remain empty. Approve the current silhouette before creating a model.
4. Set length, width, and thickness in millimeters. Create the model and inspect it by dragging to rotate and scrolling to zoom.
5. Download STL or OBJ after mesh validation succeeds.

## Profile approximation

Profile mode adds rounding and taper across the extrusion thickness. It still uses the selected silhouette as its footprint. It does not combine multiple views or infer hidden depth, so inspect the result from all sides.

## Projects and privacy

Projects are stored in this browser and are not synced to another device. Browser storage can be cleared by the browser or operating system. Image processing and mesh generation happen locally. The optional segmentation feature downloads model bytes from its configured model host, but does not upload the image.

## Troubleshooting

- If no silhouette appears, adjust threshold or polarity and use a simpler, higher-contrast image.
- If local AI fails or is too slow, continue with threshold tracing.
- If model generation rejects the outline, remove very small or touching details and prepare it again.
- If an STL appears at the wrong scale, configure the slicer to interpret STL coordinates as millimeters.
- Confirm orientation, dimensions, and print settings in your slicer before printing.
