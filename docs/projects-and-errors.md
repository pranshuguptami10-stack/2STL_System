# Projects and errors

This guide covers browser LocalStorage projects and diagnostics for the original Vite converter. Cloud jobs in `apps/web` use a separate PostgreSQL model; see the [job lifecycle guide](../apps/web/docs/job-lifecycle.md).

## Project storage

The browser app stores projects under `image2print.projects.v1`, with a 12-project cap. Before saving, `App.tsx` scales the source image to at most 1,200 pixels on its longest side and requests WebP encoding (the browser may fall back to PNG). `src/features/projects/projects.ts` validates loaded and saved records. Profile mode and settings are optional for compatibility with older records; separately uploaded view references and collage crops remain in memory and are not saved.

When changing saved fields, update `src/shared/types.ts`, project validation, open/save code in `src/app/App.tsx`, and [`projects.test.ts`](../tests/features/projects/projects.test.ts) together. Consider a versioned storage key when a schema change cannot remain backward compatible. Report storage failures rather than showing a save as successful.

## Pipeline errors

Pipeline failures use `PipelineError` in `src/shared/errors/pipelineErrors.ts`. Each error records a stable stage, code, user-facing explanation, diagnostic message, and originating cause. The stage registry maps failures to the responsible component. The application boundary reports structured console metadata and presents the failure in the accessible error dialog.

Keep `PipelineContext` to non-sensitive metadata such as settings, dimensions, MIME type, and triangle count. Do not include source pixels or data URLs. When adding a pipeline stage, update the `PipelineStage` union and `stageComponents` map together, then cover error wrapping and reporting in [`pipelineErrors.test.ts`](../tests/shared/errors/pipelineErrors.test.ts).
