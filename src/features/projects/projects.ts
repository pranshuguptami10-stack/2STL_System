import type { Project } from '../../shared/types'

const STORAGE_KEY = 'image2print.projects.v2'
const MAX_PROJECTS = 12

function isExportHistory(value: unknown): value is NonNullable<Project['exportHistory']> {
  if (!Array.isArray(value)) return false
  return value.every((item) =>
    isRecord(item) &&
    typeof item.date === 'number' && Number.isFinite(item.date) &&
    (item.format === 'stl' || item.format === 'obj') &&
    typeof item.triangleCount === 'number' && Number.isFinite(item.triangleCount) &&
    typeof item.fileSize === 'number' && Number.isFinite(item.fileSize)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.1 && value <= 2000
}

function isImageSettings(value: unknown): value is Project['imageSettings'] {
  if (!isRecord(value)) return false
  const cropRegion = value.cropRegion
  const validCropRegion = cropRegion === undefined || (
    isRecord(cropRegion) &&
    typeof cropRegion.x === 'number' && Number.isFinite(cropRegion.x) &&
    typeof cropRegion.y === 'number' && Number.isFinite(cropRegion.y) &&
    typeof cropRegion.width === 'number' && Number.isFinite(cropRegion.width) &&
    typeof cropRegion.height === 'number' && Number.isFinite(cropRegion.height) &&
    cropRegion.x >= 0 && cropRegion.y >= 0 &&
    cropRegion.width >= 0.04 && cropRegion.height >= 0.04 &&
    cropRegion.x + cropRegion.width <= 1.000001 &&
    cropRegion.y + cropRegion.height <= 1.000001
  )
  return typeof value.brightness === 'number' && Number.isFinite(value.brightness) &&
    value.brightness >= -100 && value.brightness <= 100 &&
    typeof value.contrast === 'number' && Number.isFinite(value.contrast) &&
    value.contrast >= -100 && value.contrast <= 100 &&
    typeof value.threshold === 'number' && Number.isInteger(value.threshold) &&
    value.threshold >= 0 && value.threshold <= 255 &&
    (value.polarity === 'auto' || value.polarity === 'dark' || value.polarity === 'light') &&
    typeof value.invert === 'boolean' &&
    typeof value.crop === 'number' && Number.isFinite(value.crop) &&
    value.crop >= 0 && value.crop <= 20 &&
    (value.cleanup === undefined || (typeof value.cleanup === 'number' && Number.isInteger(value.cleanup) && value.cleanup >= 0 && value.cleanup <= 10)) &&
    validCropRegion
}

function isProfileSettings(value: unknown): value is NonNullable<Project['profileSettings']> {
  return isRecord(value) &&
    typeof value.rounding === 'number' && Number.isFinite(value.rounding) &&
    value.rounding >= 0 && value.rounding <= 10 &&
    typeof value.taper === 'number' && Number.isFinite(value.taper) &&
    value.taper >= -0.3 && value.taper <= 0.3
}

function isProject(value: unknown): value is Project {
  if (!isRecord(value) || !isRecord(value.dimensions)) return false
  return typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 60 &&
    typeof value.imageUrl === 'string' &&
    /^data:image\/(?:png|jpeg|webp);base64,/i.test(value.imageUrl) &&
    isDimension(value.dimensions.length) &&
    isDimension(value.dimensions.width) &&
    isDimension(value.dimensions.height) &&
    (value.units === 'mm' || value.units === 'cm') &&
    typeof value.scale === 'number' && Number.isFinite(value.scale) &&
    value.scale >= 10 && value.scale <= 300 &&
    typeof value.maintainAspect === 'boolean' &&
    isImageSettings(value.imageSettings) &&
    (value.builderMode === undefined || value.builderMode === 'silhouette' || value.builderMode === 'multi-view') &&
    (value.profileSettings === undefined || isProfileSettings(value.profileSettings)) &&
    typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) && value.updatedAt > 0 &&
    (value.version === undefined || typeof value.version === 'number' && Number.isFinite(value.version)) &&
    (value.exportHistory === undefined || isExportHistory(value.exportHistory))
}

export function getProjects(): Project[] {
  let stored: string | null
  try {
    stored = localStorage.getItem(STORAGE_KEY)
  } catch (error) {
    throw new Error('The browser blocked access to saved Image2Print projects.', { cause: error })
  }
  if (!stored) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch (error) {
    throw new Error('Saved project data could not be decoded. Remove the invalid project data and try again.', { cause: error })
  }
  if (!Array.isArray(parsed)) throw new Error('Saved projects are not in a valid format.')
  const projects = parsed.filter(isProject)
  if (projects.length !== parsed.length) {
    console.warn('[Image2Print] Project loader skipped invalid saved project records.', {
      invalidRecords: parsed.length - projects.length,
      storageKey: STORAGE_KEY,
    })
  }
  return projects
}

export function saveProject(project: Project) {
  if (!isProject(project)) throw new Error('This project has invalid settings and cannot be saved.')
  const projects = getProjects().filter((item) => item.id !== project.id)
  projects.unshift(project)
  const savedProjects = projects.slice(0, MAX_PROJECTS)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedProjects))
  } catch (error) {
    throw new Error('Could not save this project. The browser may be out of storage space.', { cause: error })
  }
  return savedProjects
}

export function deleteProject(id: string) {
  const projects = getProjects().filter((project) => project.id !== id)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects))
  } catch (error) {
    throw new Error('Could not delete this project. The browser may have blocked local storage.', { cause: error })
  }
  return projects
}
