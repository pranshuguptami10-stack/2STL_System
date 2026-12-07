# Image2Print User Guide

This guide is for the original browser-based converter. It keeps image processing on your device and exports an extruded model from a reviewed silhouette.

## 1. Start a model

1. Open **Workspace** and drop an image into the source-image panel, or choose **browse files**.
2. Use a PNG, JPG/JPEG, or WebP image no larger than 15 MB.
3. Wait for the outline preview to appear. The converter works best with a clear, high-contrast subject against a plain background.
4. To change the image, choose **Replace**. To remove it from the current workspace, choose the trash button.

The image is downsampled for outline processing, so extremely fine details may not be retained. Transparent pixels are treated as white for thresholding.

## 2. Prepare and review the silhouette

You can prepare a silhouette with local AI foreground segmentation or use the existing threshold-based method. Neither method uploads your image. Local AI downloads the BEN2 model (about 223 MB) from Hugging Face when you request it; an internet connection is needed for the download. On CPU, analysis can take a few minutes, so keep the workspace tab open. The model stays loaded in the active app worker, but may need to download again after a reload.

1. In the source-image preview, drag a rectangle around the single subject or view you want to convert. Choose **Reset crop** to use the full image again.
2. Choose **Create seed with local AI** to separate the foreground from its background. Progress reports model download, runtime loading, and segmentation. The image pixels are passed to an in-browser worker and are not sent to Hugging Face.
3. If you prefer, choose **Switch to threshold tracing** and tune brightness, contrast, threshold, and foreground polarity instead.
4. Use **AI mask cutoff** (for AI) or **Threshold** (for threshold tracing) and **Noise cleanup** to adjust the silhouette. Higher cleanup can remove small holes and fine details, so inspect the result.
5. Review the **Prepared silhouette** black-and-white preview. White regions become solid; black regions remain empty. This exact result is converted into contours and passed to the geometry generator.
6. Choose **Approve silhouette for 3D**. The model-creation button stays disabled until the current preview has been approved. Changing the crop or an image setting regenerates the preview and requires a fresh review.

AI can help isolate a subject from a detailed background, but it cannot reconstruct a complete object from multiple drawings, infer depth, or preserve sculpted detail as a full 3D surface. The result is still a 2D silhouette for uniform-thickness extrusion. Threshold tracing remains available if you are offline or do not want the model download.

## 3. Use multiple views and a rounded profile

Choose **Multi-view profile** in the workspace to add separate front, right, back, left, and top reference images. Choose **Use for outline** on a view to make it the current silhouette input. For a single collage, upload it as the source image, crop one view with the crop editor, choose its role, and select **Save current crop as …**. You can later select that saved crop as the active outline.

The multi-view profile generator applies a user-controlled rounded edge and taper to the approved outline, and keeps the selected dimensions exact. Use **Edge rounding** and **Taper across thickness** to adjust the approximation. If the requested rounding makes nearby outline details intersect, the app automatically reduces the rounding only as much as needed to pass the same strict mesh checks; a warning below the viewer reports the adjusted value. If the outline creates multiple disconnected solids, that is also reported because the STL will keep them separate. For a single printable body, crop one view and use **Create seed with local AI** to isolate its outer silhouette before generating the model. The other view images help you compare and prepare a view; they are not fused into a hidden-depth scan, so inspect the result from all angles and adjust dimensions/profile manually. References are kept in the current browser session and are not included in saved projects; the active source image and profile settings are saved.

For threshold-based processing, the viewer can place the cropped source image on the top face using **Show source-image texture**. This is a visual aid only: texture color is not part of STL or OBJ geometry. AI-generated masks do not have a source-color texture overlay. Details that must print need to be modeled as geometry; the current profile mode does not turn image texture into raised or recessed relief.
