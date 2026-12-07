# Image processing

The root Vite converter uses the browser Canvas API for crop, threshold, and contour work. Source pixels stay in the browser for this flow.

## Crop and preparation

`src/features/image-processing/imageProcessing.ts` applies the normalized crop region before downsampling to a maximum longest side of 360 pixels. It computes alpha-composited luminance, applies brightness, contrast, foreground polarity and threshold, repairs diagonal contacts, traces contours, and removes degenerate loops. A simplified contour is accepted only while it remains a simple polygon.

The preparation result includes an outline overlay, a black-and-white `maskPreviewUrl`, and a cropped source-color `texturePreviewUrl`. The mask preview reflects the simplified contours used for geometry generation. Changing the image or its settings invalidates approval of the prepared result.

## Optional local segmentation

`src/features/image-processing/aiSegmentation.ts` starts a module worker only when the user requests local segmentation. The worker downloads the pinned BEN2 ONNX model on demand and runs it with ONNX Runtime Web/WASM. Only model bytes are fetched; image pixels are not sent to the model host.

The model returns a confidence mask, not depth or a 3D reconstruction. The configured cutoff and inversion convert it to a binary mask, then reuse the normal contour cleanup and preview path. The runtime currently uses single-threaded WASM and CPU inference can take several minutes. The model may need to be downloaded again after a browser reload.

## Maintenance notes

- Keep crops consistent between threshold and local AI paths by using the shared crop layout helper.
- Keep stale worker responses from replacing a newer image or crop; request IDs and source checks handle this today.
- Do not persist the segmentation model or confidence mask in project records.
- Add contour regressions in [`tests/features/image-processing/imageProcessing.test.ts`](../tests/features/image-processing/imageProcessing.test.ts).
