import { afterEach, describe, expect, it, vi } from 'vitest'
import { PipelineError, reportPipelineError, wrapPipelineError } from '../../../src/shared/errors/pipelineErrors'

afterEach(() => vi.restoreAllMocks())

describe('pipeline error reporting', () => {
  it('associates failures with a named component and preserves the cause', () => {
    const cause = new Error('Earcut returned no triangles.')
    const failure = wrapPipelineError(
      'polygon-triangulation',
      cause,
      'The outline could not be triangulated.',
    )

    expect(failure).toBeInstanceOf(PipelineError)
    expect(failure.stage).toBe('polygon-triangulation')
    expect(failure.component).toBe('Polygon triangulator')
    expect(failure.code).toBe('POLYGON_TRIANGULATION_FAILED')
    expect(failure.userMessage).toBe('The outline could not be triangulated.')
    expect(failure.cause).toBe(cause)
  })

  it('does not overwrite a more specific stage while propagating an error', () => {
    const failure = new PipelineError(
      'mesh-validation',
      'MESH_VALIDATION_FAILED',
      'The generated mesh is not printable.',
      'Three boundary edges were found.',
    )

    expect(wrapPipelineError(
      'geometry-extrusion',
      failure,
      'Generic geometry failure.',
    )).toBe(failure)
  })

  it('attributes crop settings errors to the interactive crop component', () => {
    const failure = wrapPipelineError(
      'image-crop',
      new Error('Crop bounds exceed the image.'),
      'Reset the crop or select a larger area.',
    )

    expect(failure.component).toBe('Interactive image crop')
    expect(failure.code).toBe('IMAGE_CROP_FAILED')
  })

  it('maps local AI stages to their responsible pipeline components', () => {
    const failure = wrapPipelineError(
      'ai-model-download',
      new Error('HTTP 503'),
      'The local AI model could not be downloaded.',
    )

    expect(failure.component).toBe('Local AI model downloader')
    expect(failure.code).toBe('AI_MODEL_DOWNLOAD_FAILED')
  })

  it('writes structured component diagnostics and safe context to the console', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failure = reportPipelineError(
      'stl-export',
      new Error('STLExporter returned an unexpected value.'),
      'The STL file could not be created.',
      { triangleCount: 128, format: 'stl' },
    )

    expect(failure.component).toBe('STL exporter')
    expect(consoleError).toHaveBeenCalledOnce()
    expect(consoleError.mock.calls[0][0]).toContain('STL exporter failed')
    expect(consoleError.mock.calls[0][1]).toMatchObject({
      stage: 'stl-export',
      component: 'STL exporter',
      diagnostic: 'STLExporter returned an unexpected value.',
      context: { triangleCount: 128, format: 'stl' },
    })
  })
})
