# Projects and troubleshooting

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
