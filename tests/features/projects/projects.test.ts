import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteProject, getProjects, saveProject } from '../../../src/features/projects/projects'
import type { Project } from '../../../src/shared/types'

const storageKey = 'image2print.projects.v1'

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'test-project',
    name: 'Test project',
    imageUrl: 'data:image/webp;base64,AA==',
    dimensions: { length: 80, width: 60, height: 20 },
    units: 'mm',
    scale: 100,
    maintainAspect: false,
    imageSettings: {
      brightness: 0,
      contrast: 0,
      threshold: 142,
      polarity: 'auto',
      invert: false,
      crop: 0,
    },
    updatedAt: 1,
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('local project storage', () => {
  it('filters malformed records before exposing saved projects', () => {
    const valid = project()
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify([valid, { ...valid, dimensions: { length: NaN } }]),
    })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(getProjects()).toEqual([valid])
    expect(console.warn).toHaveBeenCalledOnce()
  })

  it('rejects invalid projects and reports storage write failures', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded') },
    })

    expect(() => saveProject(project({ dimensions: { length: 0, width: 60, height: 20 } })))
      .toThrow(/invalid settings/)
    expect(() => saveProject(project())).toThrow(/storage space/)
  })

  it('persists deletions and returns the remaining project records', () => {
    const entries = [project(), project({ id: 'keep-project' })]
    let stored = JSON.stringify(entries)
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === storageKey ? stored : null,
      setItem: (key: string, value: string) => { if (key === storageKey) stored = value },
    })

    expect(deleteProject('test-project')).toEqual([entries[1]])
    expect(JSON.parse(stored)).toEqual([entries[1]])
  })

  it('persists crop and cleanup settings while retaining compatibility with older projects', () => {
    let stored: string | null = null
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value },
    })
    const prepared = project({
      imageSettings: {
        brightness: 0,
        contrast: 0,
        threshold: 142,
        polarity: 'auto',
        invert: false,
        crop: 0,
        cleanup: 6,
        cropRegion: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 },
      },
    })

    expect(saveProject(prepared)).toEqual([prepared])
    expect(getProjects()).toEqual([prepared])
    const legacy = project({ id: 'legacy-project' })
    expect(saveProject(legacy)).toHaveLength(2)
    expect(getProjects()).toEqual([legacy, prepared])
  })

  it('persists multi-view profile settings and rejects malformed profile values', () => {
    let stored: string | null = null
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value },
    })
    const profileProject = project({
      builderMode: 'multi-view',
      profileSettings: { rounding: 3, taper: -0.15 },
    })
    expect(saveProject(profileProject)).toEqual([profileProject])
    expect(getProjects()).toEqual([profileProject])
    expect(() => saveProject(project({
      profileSettings: { rounding: 11, taper: 0 },
    }))).toThrow(/invalid settings/)
  })

  it('keeps existing centimeter project dimensions and scale unchanged on save and load', () => {
    let stored: string | null = null
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value },
    })
    const centimeterProject = project({
      units: 'cm',
      dimensions: { length: 12.345, width: 7.89, height: 1.234 },
      scale: 137,
    })

    expect(saveProject(centimeterProject)).toEqual([centimeterProject])
    expect(getProjects()).toEqual([centimeterProject])
  })
})
