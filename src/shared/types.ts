export type Point = [number, number]

export interface CropRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface ProcessedImage {
  previewUrl: string
  maskPreviewUrl: string
  texturePreviewUrl?: string
  contours: Point[][]
  width: number
  height: number
}

export interface Dimensions {
  length: number
  width: number
  height: number
}

export type BuilderMode = 'silhouette' | 'multi-view'

export interface ProfileSettings {
  rounding: number
  taper: number
}

export interface ImageSettings {
  brightness: number
  contrast: number
  threshold: number
  polarity: 'auto' | 'dark' | 'light'
  invert: boolean
  crop: number
  cleanup?: number
  cropRegion?: CropRegion
}

export interface Project {
  id: string
  name: string
  imageUrl: string
  dimensions: Dimensions
  units: 'mm' | 'cm'
  scale: number
  maintainAspect: boolean
  imageSettings: ImageSettings
  builderMode?: BuilderMode
  profileSettings?: ProfileSettings
  updatedAt: number
}
