# Controls and export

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
