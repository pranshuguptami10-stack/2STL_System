# Image2Print User Guide

Image2Print turns a flat image into an extruded 3D model in your browser. You can adjust the detected outline, set the model's real-world dimensions, inspect the result, and export an STL or OBJ file. Your image is processed on your device; the app does not require an account or upload images to a server.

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

## 4. Adjust the outline

The controls update the detected outline:

- **Brightness** and **Contrast**: improve separation between the subject and background.
- **Threshold**: chooses which pixel intensities become foreground. If the outline is missing or reversed, try another threshold.
- **Foreground**: choose **Auto detect**, **Dark object**, or **Light object**. Auto detection estimates polarity from the image border.
- **AI mask cutoff**: controls how much of the local AI confidence mask is considered foreground. Brightness, contrast, and foreground polarity apply to threshold tracing rather than AI masks.
- **Invert mask**: swaps foreground and background.
- **Crop edges**: ignores a percentage of the image around its edges.

The preview draws the detected contour over the source. If no usable silhouette is found, adjust the controls or choose a simpler, higher-contrast image. For small specks or jagged outlines, reduce noise in the source image or tune the threshold before creating the model.

Holes in the foreground, such as the center of a ring, are retained when the outline is clear. Separate regions may produce separate solid shells. Touching or extremely narrow shapes can be difficult to triangulate reliably.

## 5. Set dimensions

Enter **Length (X)**, **Width (Y)**, and **Thickness (Z)** in the dimensions panel.

- Switch between **mm** and **cm**; the displayed final size is always in millimeters.
- **Overall scale** applies a uniform percentage to all three dimensions.
- **Maintain aspect ratio** links length and width based on the detected outline bounds. Turn it off to stretch the silhouette independently in X and Y.
- The final-size readout shows the dimensions that will be used to generate the model. The resulting mesh bounds are checked against these values.

Inputs must be between 0.1 and 2,000 in the selected unit. If a value is invalid, correct it before generating the model.

## 6. Inspect the 3D model

Choose **Create 3D model** after the outline is ready. The viewport supports:

- Dragging to orbit around the model.
- Scrolling to zoom.
- Camera presets: **Front**, **Back**, **Top**, **Side**, and **Iso**.
- **Reset camera** to return to the isometric view.
- **Solid/Wireframe** to switch display modes.

The viewer reports the model's dimensions and triangle count. The export panel also shows the bounding box and signed volume. A model is considered exportable only when validation passes.

## 7. Error messages

When an operation fails, Image2Print opens an error dialog with a plain-language explanation, the pipeline component that failed, and an error code. Dismiss the dialog to return to the workspace; any relevant inline message remains beside the affected controls.

For common issues, follow the suggested action in the dialog. For example, choose a supported image format, reduce an image that exceeds 15 MB, adjust the silhouette for contour errors, or correct dimensions before generating again. A failed operation does not enable export.

The dialog also notes that technical diagnostics are available in the browser developer console. Those details are intended for developers or support; they may include processing settings and error details, but not the image contents.

## 8. Export

- **Download STL** creates a binary STL in millimeters.
- **Export OBJ** creates an OBJ file.

If geometry validation fails, export is blocked and the workspace reports the specific mesh issue. Adjust the outline or image settings and regenerate rather than attempting to print an invalid mesh.

After downloading, open the file in your slicer and confirm its orientation, size, and print settings before printing. Flat-backed extrusions usually print best with the broad face on the build plate.

## 9. Save and reopen projects

Choose **Save to recent projects** to store the project in this browser. A project stores its name, a reduced image copy, dimensions, units, scale, aspect-ratio preference, and image-processing settings. Recent projects are kept locally, with a maximum of 12 entries.

Open **My projects** to reopen a saved project or delete it. Clearing browser storage or using another browser/device removes access to these locally stored projects.

## 10. Troubleshooting

| Problem | Try this |
| --- | --- |
| No outline appears | Use a higher-contrast image, adjust threshold/polarity, or reduce crop. |
| Outline includes the background | Try the opposite foreground polarity, raise/lower threshold, or crop unwanted edges. |
| Outline is jagged or contains tiny details | Simplify or clean the source image, then adjust threshold and regenerate. |
| Prepared silhouette contains text or several objects | Drag a crop around one view, adjust the threshold, and increase noise cleanup. Review before approving. |
| Local AI model download fails | Check your internet connection and retry, or choose threshold tracing. |
| Local AI is slow or cannot initialize | Allow the first model load to finish, use a current desktop browser, or switch to threshold tracing. |
| A small feature or hole disappears | Lower noise cleanup and adjust the threshold, then review and approve the new preview. |
| Model generation reports an invalid contour or mesh | Remove tiny/touching details or use a simpler silhouette. The app will not export a mesh that fails validation. |
| A saved project is missing | Check the same browser and device; project history is stored in local browser storage. |
| STL appears the wrong size in a slicer | Confirm the slicer interprets the STL in millimeters and compare against the workspace's final-size and bounding-box readouts. |

