# fal.ai CLI smoke test

`scripts/test-fal.ts` submits one image to the Hi3D v3.0 image-to-3D queue, polls until completion, and prints the generated GLB URL. It is an explicit integration check and may incur model usage charges; do not run it during ordinary builds or CI.

From `apps/web`, set `FAL_KEY` in `.env` or the shell and run:

```sh
npm run test:fal
npm run test:fal -- https://example.com/image.png
```

The first command uses fal's documented example image. The second uses the supplied public image URL. `FAL_TEST_IMAGE_URL` can also override the default. `FAL_MODEL_ID`, `FAL_POLL_INTERVAL_MS`, and `FAL_TEST_TIMEOUT_MS` are optional settings.

The script authenticates with `Authorization: Key …`, submits to fal's queue, checks the returned status URL, retrieves the completed response, and looks for the GLB URL in the output. The app's production submission path is documented in [job lifecycle](job-lifecycle.md).
