# Image2Print

Image2Print prepares a 2D image silhouette and converts it into a dimensioned, 3D-printable extrusion in the browser. Image pixels remain on the device. Optional local AI segmentation downloads a pinned BEN2 model when requested; image pixels are sent to the local browser worker, not to the model host.

## Run locally

```sh
npm ci
npm run dev
```

Use `npm run build` for a production bundle and `npm run preview` to serve it locally. `npm test` runs the Vitest suite.

## Workflow

1. Upload a PNG, JPEG, or WebP image up to 15 MB.
2. Adjust threshold, polarity, cleanup, or request optional local AI segmentation. Review and approve the prepared silhouette.
3. Set model dimensions in millimeters and choose silhouette extrusion or the rounded/tapered profile approximation.
4. Inspect the mesh, then export validated binary STL or OBJ. Projects can be saved in this browser.

The current modeling workflow uses one selected silhouette as the model footprint. Profile mode changes the extrusion shape; it does not combine multiple views or infer hidden depth. STL coordinates are millimeters. Invalid meshes cannot be exported.

See [the developer guide](docs/developer-guide.md) and [the user guide](docs/user-guide.md) for implementation and workflow details.
