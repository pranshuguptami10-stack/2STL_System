import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowDownToLine, ArrowRight, Axis3D, Box, Check, ChevronDown, CircleHelp,
  Clock3, Crop, Download, FileImage, FilePlus2, FileUp, FolderOpen, Gauge,
  Image as ImageIcon, Layers3, LoaderCircle, Menu, MousePointer2, Move3D, PanelRight,
  RefreshCw, Rotate3D, Save, ScanLine, ShieldCheck, SlidersHorizontal,
  Sparkles, Trash2, Upload, ZoomIn,
} from 'lucide-react'
import { Mesh } from 'three'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import ModelViewer from '../components/ModelViewer'
import ErrorDialog from '../components/ErrorDialog'
import { generateModel, generateProfileModel, type GeneratedModel } from '../features/modeling/geometry'
import { getContourBounds, processImage, processSegmentationMask, readCroppedImageData } from '../features/image-processing/imageProcessing'
import { AiSegmentationError, segmentForeground } from '../features/image-processing/aiSegmentation'
import type { AiSegmentationProgress, ForegroundMask } from '../features/image-processing/aiSegmentation'
import { PipelineError, reportPipelineError, wrapPipelineError } from '../shared/errors/pipelineErrors'
import type { PipelineContext, PipelineStage } from '../shared/errors/pipelineErrors'
import { deleteProject, getProjects, saveProject } from '../features/projects/projects'
import { CloudComputeClient } from '../utils/cloudApiClient'
import { sanitizeFilename, validateFileExtension } from '../utils/cloudFile'
import type { BuilderMode, CropRegion, Dimensions, ImageSettings, ProcessedImage, ProfileSettings, Project } from '../shared/types'

type Page = 'home' | 'workspace' | 'projects'
type CameraView = 'iso' | 'front' | 'back' | 'top' | 'side'
type ViewRole = 'front' | 'right' | 'back' | 'left' | 'top'
type ViewReference = { imageUrl: string; name: string; cropRegion?: CropRegion }
type ViewReferences = Record<ViewRole, ViewReference | null>
type ReportPipelineFailure = (
  stage: PipelineStage,
  error: unknown,
  userMessage: string,
  context?: PipelineContext,
) => PipelineError
type CachedAiMask = ForegroundMask & { imageUrl: string; cropKey: string }

function getCropKey(settings: ImageSettings) {
  return JSON.stringify([settings.crop, settings.cropRegion ?? null])
}

function formatBytes(bytes: number) {
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`
  return `${(bytes / 1_000_000).toFixed(0)} MB`
}

function getAiProgressLabel(progress: AiSegmentationProgress | null) {
  if (!progress) return 'Starting local AI…'
  if (progress.phase === 'downloading') {
    const loaded = progress.loadedBytes ?? 0
    const total = progress.totalBytes
    return total
      ? `Downloading model · ${formatBytes(loaded)} / ${formatBytes(total)}`
      : `Downloading local AI model · ${formatBytes(loaded)}`
  }
  if (progress.phase === 'loading') return 'Loading the AI model in your browser…'
  return 'Segmenting the selected image crop…'
}

const initialSettings: ImageSettings = {
  brightness: 0,
  contrast: 0,
  threshold: 142,
  polarity: 'auto',
  invert: false,
  crop: 0,
  cleanup: 3,
  adaptiveThreshold: false,
  targetAspectRatio: undefined,
}
const viewRoles: Array<{ key: ViewRole; label: string }> = [
  { key: 'front', label: 'Front' },
  { key: 'right', label: 'Right' },
  { key: 'back', label: 'Back' },
  { key: 'left', label: 'Left' },
  { key: 'top', label: 'Top' },
]
const emptyViewReferences: ViewReferences = {
  front: null,
  right: null,
  back: null,
  left: null,
  top: null,
}

function Logo({ onClick }: { onClick: () => void }) {
  return (
    <button className="brand" onClick={onClick} aria-label="Image2Print home">
      <span className="brand-mark"><Box size={19} strokeWidth={2.2} /></span>
      <span>image<span className="brand-light">2</span>print</span>
    </button>
  )
}

function Header({ page, onNavigate }: { page: Page; onNavigate: (page: Page) => void }) {
  return (
    <header className="topbar">
      <Logo onClick={() => onNavigate('home')} />
      <nav className="top-nav" aria-label="Main navigation">
        <button className={page === 'home' ? 'nav-link active' : 'nav-link'} onClick={() => onNavigate('home')}>Overview</button>
        <button className={page === 'workspace' ? 'nav-link active' : 'nav-link'} onClick={() => onNavigate('workspace')}>Workspace</button>
        <button className={page === 'projects' ? 'nav-link active' : 'nav-link'} onClick={() => onNavigate('projects')}>My projects</button>
      </nav>
      <div className="topbar-right">
        <span className="local-badge"><span /> Local processing</span>
        <button className="icon-button mobile-menu" aria-label="Open workspace" onClick={() => onNavigate('workspace')}><Menu size={18} /></button>
        <span className="avatar" title="No account required" aria-hidden="true">G</span>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <span>Image2Print <span className="muted">· 100% in your browser</span></span>
      <span><ShieldCheck size={14} /> Your images never leave this device</span>
    </footer>
  )
}

function Landing({ onStart, onProjects, projects }: { onStart: () => void; onProjects: () => void; projects: Project[] }) {
  return (
    <main className="landing">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> BROWSER-BASED 3D WORKSHOP</div>
          <h1>Turn 2D images into<br /><span>3D printable models.</span></h1>
          <p>From a simple silhouette to a print-ready solid. Shape your image, set exact dimensions, and export a real STL — all on your device.</p>
          <div className="hero-actions">
            <button className="button button-primary button-large" onClick={onStart}><Upload size={17} /> Start creating <ArrowRight size={16} /></button>
            <span className="no-signup"><Check size={15} /> Free · No account · No uploads</span>
          </div>
          <div className="hero-proof">
            <span><ScanLine size={15} /> Smart silhouette tracing</span>
            <i />
            <span><Box size={15} /> Printable solid geometry</span>
          </div>
        </div>
        <div className="hero-visual">
          <div className="hero-card">
            <div className="hero-card-top"><span><span className="status-dot" /> WORKSPACE PREVIEW</span><span className="file-pill">LOCAL TOOL</span></div>
            <div className="hero-model-wrap">
              <div className="model-glow" />
              <svg className="hero-model" viewBox="0 0 360 260" role="img" aria-label="3D rendered sample model">
                <defs>
                  <linearGradient id="topFace" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#8291ff" /><stop offset="1" stopColor="#5868d9" /></linearGradient>
                  <linearGradient id="sideFace" x1="0" x2="1"><stop stopColor="#414fba" /><stop offset="1" stopColor="#283178" /></linearGradient>
                  <linearGradient id="frontFace" x1="0" x2="0.9" y1="0" y2="1"><stop stopColor="#5968dd" /><stop offset="1" stopColor="#3948ad" /></linearGradient>
                  <filter id="shadow" x="-40%" y="-50%" width="180%" height="200%"><feGaussianBlur stdDeviation="13" /></filter>
                </defs>
                <ellipse cx="176" cy="210" rx="105" ry="20" fill="#6273ff" opacity=".23" filter="url(#shadow)" />
                <g transform="translate(0,-2)">
                  <path d="M92 151 174 103 263 151 181 200Z" fill="url(#topFace)" />
                  <path d="M92 151 181 200 181 225 92 176Z" fill="url(#frontFace)" />
                  <path d="M181 200 263 151 263 177 181 225Z" fill="url(#sideFace)" />
                  <path d="M118 151 174 119 237 153 181 186Z" fill="#171a28" />
                  <path d="M118 151 181 186 181 205 118 170Z" fill="#292f71" />
                  <path d="M181 186 237 153 237 172 181 205Z" fill="#20275f" />
                  <path d="M116 149 174 116 239 151" fill="none" stroke="#aeb7ff" strokeWidth="1.5" opacity=".62" />
                </g>
              </svg>
              <div className="model-axis axis-x"><span>84 mm</span></div>
              <div className="model-axis axis-y"><span>56 mm</span></div>
            </div>
            <div className="hero-card-bottom">
              <div><span className="mini-label">DIMENSIONS</span><strong>84 × 56 × 12 <small>mm</small></strong></div>
              <span className="model-type"><Layers3 size={14} /> Watertight mesh</span>
            </div>
          </div>
          <div className="float-note note-image"><span className="note-icon"><ImageIcon size={15} /></span><span><b>Shape your outline</b><small>Adjust it before extrusion</small></span><Check className="note-check" size={15} /></div>
          <div className="float-note note-export"><span className="note-icon violet"><Download size={15} /></span><span><b>Export your model</b><small>STL & OBJ · millimeters</small></span></div>
          <div className="decor-grid" />
        </div>
      </section>

      <section className="how-section">
        <div className="section-head"><div><div className="eyebrow">A SIMPLE WORKFLOW</div><h2>From image to object in minutes</h2></div><p>Precise tools, minus the learning curve of a full CAD suite.</p></div>
        <div className="steps-grid">
          {[
            { icon: FileImage, n: '01', title: 'Add an image', detail: 'Start with a high-contrast photo, logo, or silhouette.' },
            { icon: SlidersHorizontal, n: '02', title: 'Shape the outline', detail: 'Tune threshold, crop, and contrast until it looks right.' },
            { icon: Axis3D, n: '03', title: 'Set dimensions', detail: 'Choose exact real-world size and extrusion thickness.' },
            { icon: ArrowDownToLine, n: '04', title: 'Export & print', detail: 'Download a watertight STL ready for your slicer.' },
          ].map(({ icon: Icon, n, title, detail }) => (
            <article className="step-card" key={n}><div className="step-icon"><Icon size={18} /></div><span className="step-number">{n}</span><h3>{title}</h3><p>{detail}</p></article>
          ))}
        </div>
      </section>

      <section className="feature-strip">
        <div className="feature-intro"><div className="eyebrow">MADE FOR MAKERS</div><h2>Everything you need.<br />Nothing you don't.</h2><p>No accounts, cloud queues, or hidden costs. Just a focused tool that runs locally.</p><button className="text-button" onClick={onStart}>Open the workspace <ArrowRight size={15} /></button></div>
        <div className="feature-list">
          <div><span className="feature-icon"><Rotate3D size={17} /></span><span><b>Real 3D, not a mockup</b><small>Rotate, inspect, and measure your generated solid.</small></span></div>
          <div><span className="feature-icon"><Gauge size={17} /></span><span><b>Dimensions you can trust</b><small>Set the model in millimeters or centimeters.</small></span></div>
          <div><span className="feature-icon"><ShieldCheck size={17} /></span><span><b>Private by design</b><small>Image processing and export stay on your device.</small></span></div>
          <div><span className="feature-icon"><Clock3 size={17} /></span><span><b>Your projects, remembered</b><small>Keep recent designs in local browser storage.</small></span></div>
        </div>
      </section>

      <section className="supported-row"><div><span className="mini-label">SUPPORTED INPUTS</span><strong>PNG <i /> JPG <i /> JPEG <i /> WEBP</strong></div><span>Best results with clear, high-contrast images</span><button className="button button-secondary" onClick={onStart}>Try it now <ArrowRight size={15} /></button></section>
      {projects.length > 0 && <button className="recent-hint" onClick={onProjects}><FolderOpen size={15} /> You have {projects.length} saved project{projects.length === 1 ? '' : 's'} ready to continue.</button>}
    </main>
  )
}

function RangeControl({ label, value, min, max, suffix, onChange }: {
  label: string; value: number; min: number; max: number; suffix?: string; onChange: (value: number) => void
}) {
  return (
    <label className="range-control">
      <span className="range-heading"><span>{label}</span><span>{value}{suffix ?? ''}</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  )
}

function DimensionInput({ label, value, onChange, unit }: { label: string; value: number; onChange: (value: number) => void; unit: string }) {
  return (
    <label className="dimension-input"><span>{label}</span><span className="dimension-field"><input type="number" min="0.1" max="2000" step="0.1" value={value} onChange={(event) => onChange(Number(event.target.value))} /><i>{unit}</i></span></label>
  )
}

function MultiViewReferences({
  references, imageUrl, onUpload, onUse, onCaptureCrop, onRemoveReference, onRenameReference,
}: {
  references: ViewReferences
  imageUrl: string | null
  onUpload: (role: ViewRole, file: File) => void
  onUse: (reference: ViewReference) => void
  onCaptureCrop: (role: ViewRole) => void
  onRemoveReference?: (role: ViewRole) => void
  onRenameReference?: (role: ViewRole, newName: string) => void
}) {
  // Auto-detect view role from filename keywords
  const detectViewRole = (filename: string): ViewRole => {
    const lower = filename.toLowerCase()
    if (lower.includes('front')) return 'front'
    if (lower.includes('back')) return 'back'
    if (lower.includes('left')) return 'left'
    if (lower.includes('right')) return 'right'
    if (lower.includes('top')) return 'top'
    // Fallback: assign based on circular order from current references
    const taken = viewRoles.filter(r => references[r]?.imageUrl).map(r => r)
    const available = viewRoles.filter(r => !taken.includes(r))
    return available[0] || 'front'
  }

  const [role, setRole] = useState<ViewRole>('front')
  const inputRefs = useRef<Partial<Record<ViewRole, HTMLInputElement | null>>>({})

  return (
    <div className="panel-section multiview-references">
      <SectionTitle icon={Layers3} title="View references" aside={<span className="small-muted">Local only</span>} />
      <p className="multiview-note">Add separate orthographic views, or upload one collage above and crop each view in turn. Use a view as the outline source to prepare its silhouette.</p>
      <div className="view-reference-grid">
        {viewRoles.map(({ key, label }) => {
          const reference = references[key]
          const isTaken = Object.values(references).some(r => r?.imageUrl === reference?.imageUrl)
          return (
            <div className="view-reference" key={key}>
              <input
                ref={(element) => { inputRefs.current[key] = element }}
                className="visually-hidden"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) onUpload(key, file)
                  event.target.value = ''
                }}
              />
              {reference ? (
                <div className="view-reference-content">
                  <img src={reference.imageUrl} alt={`${label} view reference`} />
                  <div className="view-reference-overlay">
                    {reference.cropRegion && <div className="crop-region-overlay" style={{
                      left: reference.cropRegion.x * 100 + '%',
                      top: reference.cropRegion.y * 100 + '%',
                      width: Math.max(0, reference.cropRegion.width * 100) + '%',
                      height: Math.max(0, reference.cropRegion.height * 100) + '%',
                      border: '2px solid #59d6b5',
                      pointerEvents: 'none',
                    }} />}
                  </div>}
                  <div className="view-reference-info">
                    <b>{label}</b>
                    {reference.role && <span className="view-role-badge" style={{ color: '#59d6b5', fontSize: '7px', marginLeft: '4px' }}>• {reference.role}</span>}
                  </div>
                  <button className="view-reference-use" type="button" onClick={() => onUse(reference)}>Use for outline</button>
                  {onRemoveReference && <button className="view-reference-remove" type="button" onClick={() => onRemoveReference(key)} title="Remove view"><Trash2 size={10} /></button>}
                </div>
              ) : (
                <span className="view-reference-empty"><ImageIcon size={14} /></span>
              )}
              <div>
                <b>{label}</b>
                {reference ? (
                  <>
                    <button type="button" onClick={() => inputRefs.current[key]?.click()}>Replace</button>
                    {onRenameReference && <button className="view-reference-rename" type="button" onClick={() => {
                      const newName = prompt(`Rename "${label}"`, label)
                      if (newName && newName !== label) onRenameReference(key, newName)
                    }}>Rename</button>}
                  </>
                ) : (
                  <button type="button" onClick={() => inputRefs.current[key]?.click()}>Add view</button>
                )}
              </div>
              {reference && reference.role !== role && <span className="view-role-indicator" style={{ color: '#59d6b5', fontSize: '7px', marginLeft: '4px' }}>• {reference.role}</span>}
            </div>
          )
        })}
      </div>
      <label className="select-control view-role-select">
        <span>Collage crop role</span>
        <span className="select-wrap"><select value={role} onChange={(event) => setRole(event.target.value as ViewRole)}>{viewRoles.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={13} /></span>
      </label>
      <button className="button button-secondary capture-view-button" type="button" onClick={() => onCaptureCrop(role)} disabled={!imageUrl}>
        <Crop size={13} /> Save current crop as {role}
      </button>
      {references[role]?.cropRegion && <small className="view-crop-saved">Saved crop for {role}; choose “Use for outline” to process it.</small>}
      <p className="multiview-limit">Approximate profile mode uses the selected silhouette as its footprint and applies a rounded/tapered extrusion. Extra views are references, not an automatic hidden-depth reconstruction. Color texture is viewer-only and is not included in STL.</p>
    </div>
  )
}

function SectionTitle({ icon: Icon, title, aside }: { icon: typeof Box; title: string; aside?: React.ReactNode }) {
  return <div className="section-title"><span><Icon size={15} />{title}</span>{aside}</div>
}

function CropEditor({ imageUrl, cropRegion, onCropChange }: {
  imageUrl: string; cropRegion?: CropRegion; onCropChange: (region?: CropRegion) => void
}) {
  const imageRef = useRef<HTMLImageElement>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const [draft, setDraft] = useState<CropRegion>(cropRegion ?? { x: 0, y: 0, width: 1, height: 1 })
  useEffect(() => setDraft(cropRegion ?? { x: 0, y: 0, width: 1, height: 1 }), [cropRegion])

  const pointFromEvent = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = imageRef.current?.getBoundingClientRect()
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    }
  }
  const regionFromPoint = (point: { x: number; y: number }, start: { x: number; y: number }): CropRegion => ({
    x: Math.min(point.x, start.x),
    y: Math.min(point.y, start.y),
    width: Math.abs(point.x - start.x),
    height: Math.abs(point.y - start.y),
  })
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const point = pointFromEvent(event)
    if (!point) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = point
    setDraft({ x: point.x, y: point.y, width: 0, height: 0 })
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return
    const point = pointFromEvent(event)
    if (point) setDraft(regionFromPoint(point, dragStart.current))
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current
    const point = pointFromEvent(event)
    dragStart.current = null
    if (!start || !point) return
    const region = regionFromPoint(point, start)
    if (region.width >= 0.04 && region.height >= 0.04) {
      setDraft(region)
      onCropChange(region)
    } else {
      setDraft(cropRegion ?? { x: 0, y: 0, width: 1, height: 1 })
    }
  }
  const resetCrop = () => {
    setDraft({ x: 0, y: 0, width: 1, height: 1 })
    onCropChange(undefined)
  }

  return (
    <>
      <div
        className="crop-editor"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { dragStart.current = null; setDraft(cropRegion ?? { x: 0, y: 0, width: 1, height: 1 }) }}
        aria-label="Drag over the image to select a crop"
      >
        <img ref={imageRef} src={imageUrl} alt="Uploaded source; drag to select the subject to process" draggable={false} />
        <span className="crop-shade" style={{ left: 0, top: 0, width: '100%', height: `${draft.y * 100}%` }} />
        <span className="crop-shade" style={{
          left: 0, top: `${(draft.y + draft.height) * 100}%`, width: '100%',
          height: `${Math.max(0, 100 - (draft.y + draft.height) * 100)}%`,
        }} />
        <span className="crop-shade" style={{
          left: 0, top: `${draft.y * 100}%`, width: `${draft.x * 100}%`, height: `${draft.height * 100}%`,
        }} />
        <span className="crop-shade" style={{
          left: `${(draft.x + draft.width) * 100}%`, top: `${draft.y * 100}%`,
          width: `${Math.max(0, 100 - (draft.x + draft.width) * 100)}%`, height: `${draft.height * 100}%`,
        }} />
        <span className="crop-selection" style={{
          left: `${draft.x * 100}%`,
          top: `${draft.y * 100}%`,
          width: `${draft.width * 100}%`,
          height: `${draft.height * 100}%`,
        }} />
      </div>
      <p className="crop-hint">Drag around one subject or view; release to prepare that crop.</p>
      {cropRegion && <button className="crop-reset" type="button" onClick={resetCrop}>Reset crop</button>}
    </>
  )
}

function UploadPanel({ imageUrl, fileName, cropRegion, onCropChange, onFile, onRemove, error, onThresholdPreview }: {
  imageUrl: string | null; fileName: string; cropRegion?: CropRegion; onCropChange: (region?: CropRegion) => void
  onFile: (file: File) => void; onRemove: () => void; error: string | null; onThresholdPreview?: (threshold: number) => void
}) {
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const acceptFile = (file?: File) => {
    if (file) onFile(file)
  }
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    acceptFile(event.dataTransfer.files[0])
  }

  // Real-time contour preview hook
  useEffect(() => {
    if (!imageUrl || !onThresholdPreview) return
    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      onThresholdPreview(parseInt(event.target.value, 10))
    }
    const thresholdInput = document.getElementById('threshold-control')
    if (thresholdInput) {
      thresholdInput.addEventListener('change', handleChange)
    }
    return () => {
      if (thresholdInput) {
        thresholdInput.removeEventListener('change', handleChange)
      }
    }
  }, [imageUrl, onThresholdPreview])

  return (
    <div className="panel-section">
      <SectionTitle icon={ImageIcon} title="Source image" />
      {imageUrl ? (
        <div className="source-preview">
          <CropEditor imageUrl={imageUrl} cropRegion={cropRegion} onCropChange={onCropChange} />
          <div className="source-info"><FileImage size={14} /><span title={fileName}>{fileName}</span></div>
          <div className="source-actions"><button onClick={() => inputRef.current?.click()}><RefreshCw size={13} /> Replace</button><button className="danger-quiet" onClick={onRemove} aria-label="Remove image"><Trash2 size={13} /></button></div>
        </div>
      ) : (
        <div className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop} onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click() }}>
          <span className="upload-icon"><FileUp size={19} /></span><b>Drop your image here</b><span>or <u>browse files</u></span><small>PNG, JPG, JPEG, WEBP · up to 15 MB</small>
        </div>
      )}
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event: ChangeEvent<HTMLInputElement>) => { acceptFile(event.target.files?.[0]); event.target.value = '' }} />
      {error && <p className="inline-error"><CircleHelp size={13} />{error}</p>}
      {imageUrl && <button className="replace-link" onClick={() => inputRef.current?.click()}><FilePlus2 size={13} /> Choose a different image</button>}
    </div>
  )
}

function Workspace({
  imageUrl, fileName, processed, busy, processError, settings, setSettings, onFile, onRemove,
  aiBusy, aiProgress, aiSeedActive, aiError, onRunAi, onUseThreshold,
  references, onReferenceUpload, onUseReference, onCaptureCrop,
  outlineApproved, setOutlineApproved, builderMode, setBuilderMode, profile, setProfile,
  dimensions, setDimensions, units, setUnits, scale, setScale, maintainAspect, setMaintainAspect,
  model, setModel,   onSave, projectName, setProjectName, saveMessage, saveError,
  onPipelineError,
}: {
  imageUrl: string | null; fileName: string; processed: ProcessedImage | null; busy: boolean; processError: string | null
  references: ViewReferences
  onReferenceUpload: (role: ViewRole, file: File) => void
  onUseReference: (reference: ViewReference) => void
  onCaptureCrop: (role: ViewRole) => void
  aiBusy: boolean; aiProgress: AiSegmentationProgress | null; aiSeedActive: boolean
  aiError: string | null; onRunAi: () => void; onUseThreshold: () => void
  settings: ImageSettings; setSettings: (settings: ImageSettings) => void
  outlineApproved: boolean; setOutlineApproved: (approved: boolean) => void
  builderMode: BuilderMode; setBuilderMode: (mode: BuilderMode) => void
  profile: ProfileSettings; setProfile: (profile: ProfileSettings) => void
  onFile: (file: File) => void; onRemove: () => void
  dimensions: Dimensions; setDimensions: (dimensions: Dimensions) => void
  units: 'mm' | 'cm'; setUnits: (units: 'mm' | 'cm') => void
  scale: number; setScale: (scale: number) => void
  maintainAspect: boolean; setMaintainAspect: (maintain: boolean) => void
  model: GeneratedModel | null; setModel: (model: GeneratedModel | null) => void
  onSave: () => void; projectName: string; setProjectName: (name: string) => void; saveMessage: string; saveError: boolean
  onPipelineError: ReportPipelineFailure
}) {
  const [view, setView] = useState<CameraView>('iso')
  const [cameraResetId, setCameraResetId] = useState(0)
  const [showTexture, setShowTexture] = useState(true)
  const [meshError, setMeshError] = useState('')
  const toMm = units === 'cm' ? 10 : 1
  const actual = useMemo(() => ({
    length: dimensions.length * toMm * scale / 100,
    width: dimensions.width * toMm * scale / 100,
    height: dimensions.height * toMm * scale / 100,
  }), [dimensions, toMm, scale])
  const setDimension = (key: keyof Dimensions, value: number) => {
    setMeshError('')
    if (!Number.isFinite(value) || value <= 0) {
      setDimensions({ ...dimensions, [key]: value })
      setModel(null)
      return
    }
    const updated = { ...dimensions, [key]: value }
    if (maintainAspect && processed && (key === 'length' || key === 'width')) {
      const bounds = getContourBounds(processed.contours)
      const ratio = (bounds.maxX - bounds.minX) / (bounds.maxY - bounds.minY)
      if (key === 'length') updated.width = value / ratio
      else updated.length = value * ratio
    }
    setDimensions(updated)
    setModel(null)
  }
  const changeUnits = (unit: 'mm' | 'cm') => {
    if (unit === units) return
    const conversion = unit === 'cm' ? 0.1 : 10
    setDimensions({
      length: dimensions.length * conversion,
      width: dimensions.width * conversion,
      height: dimensions.height * conversion,
    })
    setUnits(unit)
    setModel(null)
    setMeshError('')
  }
  const toggleAspectRatio = () => {
    if (!maintainAspect && processed) {
      const bounds = getContourBounds(processed.contours)
      setDimensions({ ...dimensions, width: dimensions.length * (bounds.maxY - bounds.minY) / (bounds.maxX - bounds.minX) })
      setModel(null)
    }
    setMaintainAspect(!maintainAspect)
  }
  const generate = () => {
    setMeshError('')
    if (model) model.geometry.dispose()
    if (!outlineApproved) {
      const failure = onPipelineError(
        'contour-validation',
        new Error('The prepared silhouette has not been approved.'),
        'Review the prepared silhouette and approve it before creating the 3D model.',
      )
      setMeshError(failure.userMessage)
      return
    }
    if (!processed) {
      const failure = onPipelineError(
        'geometry-extrusion',
        new Error('No processed silhouette is available.'),
        'Upload an image and wait for its outline to finish processing before creating a model.',
      )
      setMeshError(failure.userMessage)
      return
    }
    if (Object.values(dimensions).some((value) => !Number.isFinite(value) || value < 0.1 || value > 2000)) {
      const failure = onPipelineError(
        'dimension-validation',
        new Error(`Received dimensions outside the allowed 0.1–2,000 ${units} range.`),
        `Enter length, width, and thickness between 0.1 and 2,000 ${units}.`,
        { units },
      )
      setMeshError(failure.userMessage)
      return
    }
    try {
      const result = builderMode === 'multi-view'
        ? generateProfileModel(processed.contours, actual, {
          rounding: profile.rounding * scale / 100,
          taper: profile.taper,
        })
        : generateModel(processed.contours, actual)
      setMeshError('')
      setModel(result)
    } catch (error) {
      setModel(null)
      const failure = onPipelineError(
        'geometry-extrusion',
        error,
        builderMode === 'multi-view'
          ? 'The view profile could not be converted into a valid 3D model. Review the outline, rounding, taper, and dimensions, then try again.'
          : 'The silhouette could not be converted into a valid 3D model. Review the outline and dimensions, then try again.',
        {
          contourCount: processed.contours.length,
          lengthMm: actual.length,
          widthMm: actual.width,
          heightMm: actual.height,
        },
      )
      setMeshError(failure.userMessage)
    }
  }
  const repairMesh = (geometry: BufferGeometry): BufferGeometry => {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  if (!index || index.count % 3 !== 0) return geometry

  // Build a map of unique vertices and remap indices
  const vertexId = new Array(position.count)
  const canonicalVertices = new Map<string, number>()
  let nextId = 0
  for (let vertex = 0; vertex < position.count; vertex++) {
    const key = `${position.getX(vertex).toFixed(6)},${position.getY(vertex).toFixed(6)},${position.getZ(vertex).toFixed(6)}`
    if (!canonicalVertices.has(key)) canonicalVertices.set(key, nextId++)
    vertexId[vertex] = canonicalVertices.get(key)!
  }

  // Remap indices to unique vertex IDs
  const uniqueIndex: number[] = []
  for (let i = 0; i < index.count; i++) {
    uniqueIndex.push(vertexId[index.getX(i)])
  }

  // Rebuild geometry with unique vertices only
  const repaired = new BufferGeometry()
  repaired.setAttribute('position', new Float32BufferAttribute(position.array, 3))
  repaired.setIndex(new BufferAttribute(new Uint32Array(uniqueIndex), 3))

  // Compute normals for proper export
  repaired.computeVertexNormals()

  return repaired
}

const cloudClient = new CloudComputeClient(process.env.REACT_APP_API_BASE_URL || '')

const exportModel = async (format: 'stl' | 'obj') => {
    if (!model) return
    if (!model.validation.valid) {
      const failure = onPipelineError(
        'mesh-validation',
        new Error(model.validation.errors.join(' ')),
        `Export was blocked because the mesh did not pass printability checks: ${model.validation.errors.join(' ')}`,
        { triangleCount: model.triangleCount, validationErrors: model.validation.errors.length },
      )
      setMeshError(failure.userMessage)
      return
    }
    try {
      // Apply mesh repair/healing before export to handle non-manifold and degenerate cases
      const repairedGeometry = repairMesh(model.geometry)
      const repairMeshObj = new Mesh(repairedGeometry)

      // Option 1: Local export (original behavior)
      if (format === 'stl') {
        const output = new STLExporter().parse(repairMeshObj, { binary: true })
        if (typeof output === 'string') throw new Error('STL export did not produce a binary mesh.')
        const blob = new Blob([output], { type: 'application/octet-stream' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `${projectName.trim().replace(/[^a-z0-9-_]+/gi, '-') || 'image2print-model'}.stl`
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      } else {
        // Ensure normals and proper winding for OBJ export
        repairedGeometry.computeVertexNormals()
        const blob = new Blob([new OBJExporter().parse(repairMeshObj)], { type: 'text/plain' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `${projectName.trim().replace(/[^a-z0-9-_]+/gi, '-') || 'image2print-model'}.obj`
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }

      // Option 2: Cloud GPU export (if user prefers cloud pipeline)
      // TODO: Add cloud export button/confirmation UI separate from local export
      // const cloudResult = await cloudClient.getUploadUrl({
      //   projectId: projectId || 'temp',
      //   filename: `${projectName}.stl`,
      //   mimeType: 'application/octet-stream',
      // })
      // // Upload the repaired geometry to S3 presigned URL
      // // ... trigger GPU pipeline via S3 event → RunPod/Replicate/Modal
      // // ... download result from S3 models/ prefix

    } catch (error) {
      const failure = onPipelineError(
        format === 'stl' ? 'stl-export' : 'obj-export',
        error,
        `The ${format.toUpperCase()} file could not be created. Try exporting again or regenerate the model.`,
        { triangleCount: model.triangleCount, format },
      )
      setMeshError(failure.userMessage)
    }
  }
  const updateSettings = (patch: Partial<ImageSettings>) => {
    setSettings({ ...settings, ...patch })
    setModel(null)
    setMeshError('')
    setOutlineApproved(false)
  }

  const getStepStatus = (step: 'image' | 'outline' | 'model' | 'export', imageUrl: string | null, outlineApproved: boolean, processed: ProcessedImage | null, model: GeneratedModel | null) => {
    switch (step) {
      case 'image':
        return imageUrl ? 'complete' : 'active'
      case 'outline':
        return outlineApproved ? 'complete' : processed ? 'active' : imageUrl ? 'active' : 'pending'
      case 'model':
        return model ? 'complete' : outlineApproved ? 'active' : 'pending'
      case 'export':
        return model ? 'complete' : 'active'
    }
  }

  const getStepLabel = (step: 'image' | 'outline' | 'model' | 'export') => {
    const labels: Record<'image' | 'outline' | 'model' | 'export', string> = {
      image: '1. Image',
      outline: '2. Outline',
      model: '3. Model',
      export: '4. Export',
    }
    return labels[step]
  }

  return (
    <main className="workspace">
      <div className="workspace-heading"><div><div className="eyebrow">YOUR 3D WORKSHOP</div><h1>Workspace</h1></div><div className="workspace-status"><span className="status-dot" /> All processing happens locally</div></div>
      <div className="workflow-steps">
        {['image', 'outline', 'model', 'export'].map((step, index) => {
          const status = getStepStatus(step, imageUrl, outlineApproved, processed, model)
          return (
            <div className={`workflow-step ${status}`} key={step} aria-label={getStepLabel(step)}>
              <b>{status === 'complete' ? <Check size={12} /> : status === 'active' ? '' : index + 1}</b>
              {status !== 'pending' && <i />}
            </div>
          )
        })}
      </div>

      <div className="workbench">
        <aside className="tool-panel left-panel">
          <div className="panel-heading"><div><span className="panel-kicker">STEP 01 — 02</span><h2>Image & outline</h2></div></div>
          <div className="panel-section reconstruction-mode">
            <SectionTitle icon={Layers3} title="Build method" />
            <div className="mode-toggle" role="group" aria-label="Build method">
              <button className={builderMode === 'silhouette' ? 'mode-selected' : ''} onClick={() => { setBuilderMode('silhouette'); setModel(null); setMeshError('') }}>Silhouette</button>
              <button className={builderMode === 'multi-view' ? 'mode-selected' : ''} onClick={() => { setBuilderMode('multi-view'); setModel(null); setMeshError('') }}>Multi-view profile</button>
            </div>
            {builderMode === 'multi-view' && (
              <>
                <RangeControl label="Edge rounding" value={profile.rounding} min={0} max={10} suffix=" mm" onChange={(rounding) => { setProfile({ ...profile, rounding }); setModel(null) }} />
                <RangeControl label="Taper across thickness" value={Math.round(profile.taper * 100)} min={-30} max={30} suffix="%" onChange={(value) => { setProfile({ ...profile, taper: value / 100 }); setModel(null) }} />
                <p className="profile-explanation">This creates a closed, rounded and optionally tapered solid from the approved outline. Use dimensions to set depth; this is an editable approximation, not automatic 3D scanning.</p>
              </>
            )}
          </div>
          <UploadPanel imageUrl={imageUrl} fileName={fileName} cropRegion={settings.cropRegion}
            onCropChange={(cropRegion) => updateSettings({ cropRegion })} onFile={onFile} onRemove={onRemove} error={processError} />
          {builderMode === 'multi-view' && (
            <MultiViewReferences references={references} imageUrl={imageUrl}
              onUpload={onReferenceUpload} onUse={onUseReference} onCaptureCrop={onCaptureCrop}
              onRemoveReference={removeViewReference} onRenameReference={renameViewReference} />
          )}
          {imageUrl && (
            <div className="panel-section ai-segmentation">
              <SectionTitle icon={Sparkles} title="Image understanding" aside={<span className="small-muted">Runs locally</span>} />
              <button className={`button ${aiSeedActive ? 'button-secondary' : 'button-primary'} ai-segment-button`}
                onClick={onRunAi} disabled={aiBusy || busy}>
                {aiBusy ? <LoaderCircle className="spin-icon" size={14} /> : <Sparkles size={14} />}
                {aiBusy ? getAiProgressLabel(aiProgress) : 'Create seed with local AI'}
              </button>
              <p>BEN2 separates the foreground from your selected crop. The model download is about 223 MB; CPU analysis can take a few minutes. Your image pixels stay on this device.</p>
              {aiBusy && <div className="ai-progress" role="status">{getAiProgressLabel(aiProgress)}</div>}
              {aiError && <p className="inline-error"><CircleHelp size={13} />{aiError}</p>}
              {aiSeedActive && <button className="text-button ai-fallback" onClick={onUseThreshold}>Switch to threshold tracing</button>}
              {aiSeedActive && <p className="ai-active-note">AI seed active. Mask cutoff and noise cleanup shape the seed; brightness and foreground polarity are for threshold mode.</p>}
            </div>
          )}
          <div className="panel-section adjustments">
            <SectionTitle icon={SlidersHorizontal} title="Adjust image" aside={<span className="small-muted">Live preview</span>} />
            {imageUrl ? (
              <>
                <RangeControl label="Brightness" value={settings.brightness} min={-100} max={100} onChange={(brightness) => updateSettings({ brightness })} />
                <RangeControl label="Contrast" value={settings.contrast} min={-100} max={100} onChange={(contrast) => updateSettings({ contrast })} />
                <RangeControl label={aiSeedActive ? 'AI mask cutoff' : 'Threshold'} value={settings.threshold} min={0} max={255} onChange={(threshold) => { updateSettings({ threshold }); onThresholdPreview?.(threshold) }} />
                <div className="threshold-control-row">
                  <label className="select-control"><span>Threshold mode</span><span className="select-wrap"><select value={settings.adaptiveThreshold ? 'adaptive' : 'single'} onChange={(event) => updateSettings({ adaptiveThreshold: event.target.value === 'adaptive' })}><option value="single">Single cutoff</option><option value="adaptive">Multi-level (Otsu)</option></select><ChevronDown size={13} /></span></label>
                  <RangeControl label={aiSeedActive ? 'AI mask cutoff' : 'Threshold'} value={settings.threshold} min={0} max={255} onChange={(threshold) => { updateSettings({ threshold }); onThresholdPreview?.(threshold) }} />
                </div>
                <label className="select-control"><span>Foreground</span><span className="select-wrap"><select value={settings.polarity} onChange={(event) => updateSettings({ polarity: event.target.value as ImageSettings['polarity'] })}><option value="auto">Auto detect</option><option value="dark">Dark object</option><option value="light">Light object</option></select><ChevronDown size={13} /></span></label>
                <RangeControl label="Crop edges" value={settings.crop} min={0} max={20} suffix="%" onChange={(crop) => updateSettings({ crop })} />
                <RangeControl label="Aspect ratio" value={Math.round((settings.targetAspectRatio ?? 1) * 100) / 100} min={0.1} max={5} step={0.05} suffix="" onChange={(value) => updateSettings({ targetAspectRatio: value })} />
                <RangeControl label="Noise cleanup" value={settings.cleanup ?? 3} min={0} max={10} onChange={(cleanup) => updateSettings({ cleanup })} />
                <button className={`toggle-row ${settings.invert ? 'toggle-on' : ''}`} onClick={() => updateSettings({ invert: !settings.invert })}><span><Crop size={14} /> Invert mask</span><i className="toggle"><b /></i></button>
                <div className="outline-preview">{processed ? <img src={processed.previewUrl} alt="Detected silhouette outline" /> : <div className="outline-empty"><LoaderCircle size={16} /> Preparing outline…</div>}</div>
                <div className="outline-label"><span><span className="legend-line" /> Detected outline</span>{processed && <b>{processed.contours.length} contour{processed.contours.length === 1 ? '' : 's'}</b>}</div>
                <div className="threshold-preview">Threshold: <b>{settings.threshold}</b> — {processed?.contours.length || 0} contours detected</div>
              </>
            ) : (
              <div className="adjust-empty"><SlidersHorizontal size={17} /><span>Add an image to adjust its outline.</span></div>
            )}
          </div>
          {processed && (
            <div className="panel-section preparation-output">
              <SectionTitle icon={ScanLine} title="Prepared silhouette" aside={<span className="small-muted">Geometry input</span>} />
              <div className="mask-preview"><img src={processed.maskPreviewUrl} alt="Cleaned black-and-white silhouette that will be used to create 3D geometry" /></div>
              <p>White becomes solid; black stays empty. This exact outline is passed to the 3D generator after approval.</p>
              <div className="prepared-stats">{processed.contours.length} cleaned contour{processed.contours.length === 1 ? '' : 's'} · {processed.width} × {processed.height} px</div>
              <button className={`button ${outlineApproved ? 'button-secondary' : 'button-primary'} approve-outline`}
                onClick={() => setOutlineApproved(true)} disabled={busy || aiBusy || outlineApproved}>
                {outlineApproved ? <Check size={14} /> : <ScanLine size={14} />}
                {outlineApproved ? 'Approved for 3D generation' : 'Approve silhouette for 3D'}
              </button>
            </div>
          )}
          <div className="privacy-note"><ShieldCheck size={14} /><span>Images stay on your device and are never uploaded.</span></div>
        </aside>

        <section className="viewer-panel">
          <div className="viewer-heading"><div><span className="panel-kicker">LIVE PREVIEW</span><h2>{model ? '3D model' : '3D workspace'}</h2></div></div>
          <div className="viewer-stage">
            <ModelViewer
              geometry={model?.geometry ?? null}
              view={view}
              resetId={cameraResetId}
              triangleCount={model?.triangleCount}
              watertight={Boolean(model && model.validation.boundaryEdges === 0 && model.validation.nonManifoldEdges === 0 && model.validation.nonManifoldVertices === 0 && model.validation.inconsistentEdges === 0)}
              textureUrl={showTexture ? processed?.texturePreviewUrl : undefined}
              maskUrl={showTexture ? processed?.maskPreviewUrl : undefined}
              textureSize={model?.dimensions}
            />
            <div className="viewer-overlay viewer-top-left"><span className={`live-tag ${model ? 'live-ready' : ''}`}><i /> {model ? 'MODEL READY' : 'AWAITING MODEL'}</span></div>
            <div className="viewer-overlay viewer-bottom-left"><span className="axis-label"><i className="axis-red" /> X</span><span className="axis-label"><i className="axis-green" /> Y</span><span className="axis-label"><i className="axis-blue" /> Z</span></div>
            <div className="viewer-toolbar"><span title="Drag to rotate" aria-label="Drag to rotate"><Move3D size={15} /></span><span title="Scroll to zoom" aria-label="Scroll to zoom"><ZoomIn size={15} /></span><button title="Reset camera" aria-label="Reset camera" onClick={() => { setView('iso'); setCameraResetId((value) => value + 1) }}><RefreshCw size={14} /></button></div>
            {!model && <div className="viewer-empty"><div className="viewer-empty-icon"><Box size={23} /></div><b>Your model will appear here</b><span>Upload an image, tune the outline, then create your 3D solid.</span></div>}
            {(busy || aiBusy) && <div className="viewer-busy"><LoaderCircle size={16} /> {aiBusy ? getAiProgressLabel(aiProgress) : 'Tracing image silhouette…'}</div>}
          </div>
          <div className="camera-controls"><div className="camera-views">{(['front', 'back', 'top', 'side', 'iso'] as CameraView[]).map((camera) => <button key={camera} className={view === camera ? 'camera-active' : ''} onClick={() => setView(camera)}>{camera === 'iso' ? 'Iso' : camera[0].toUpperCase() + camera.slice(1)}</button>)}</div><span><MousePointer2 size={13} /> Drag to orbit <i /> Scroll to zoom</span></div>
          {processed?.texturePreviewUrl && (
            <label className="texture-toggle"><input type="checkbox" checked={showTexture} onChange={(event) => setShowTexture(event.target.checked)} /> Show source-image texture on the top face <small>Viewer only; STL contains geometry, not color.</small></label>
          )}
          <div className="viewer-footer">
            <div className="model-stats"><span><small>SIZE</small><b>{model ? `${model.dimensions.length.toFixed(1)} × ${model.dimensions.width.toFixed(1)} × ${model.dimensions.height.toFixed(1)} mm` : '—'}</b></span><span><small>TRIANGLES</small><b>{model ? model.triangleCount.toLocaleString() : '—'}</b></span></div>
            <button className="button button-primary create-button" onClick={generate} disabled={!processed || !outlineApproved || busy || aiBusy}><Sparkles size={15} /> {model ? 'Regenerate model' : 'Create 3D model'} <ArrowRight size={15} /></button>
          </div>
          {processed && !outlineApproved && <p className="approval-hint">Review the prepared silhouette and approve it before generating geometry.</p>}
          {meshError && <p className="inline-error mesh-message"><CircleHelp size={14} />{meshError}</p>}
          {model?.warnings?.map((warning) => <p className="inline-warning mesh-message" key={warning}><CircleHelp size={14} />{warning}</p>)}
        </section>

        <aside className="tool-panel right-panel">
          <div className="panel-heading"><div><span className="panel-kicker">STEP 03 — 04</span><h2>Dimensions & export</h2></div><span className="right-panel-icon"><PanelRight size={16} /></span></div>
          <div className="panel-section dimension-section">
            <SectionTitle icon={Axis3D} title="Model dimensions" aside={<span className="exact-badge"><Check size={11} /> Exact</span>} />
            <div className="unit-toggle"><span>Units</span><div><button className={units === 'mm' ? 'unit-selected' : ''} onClick={() => changeUnits('mm')}>mm</button><button className={units === 'cm' ? 'unit-selected' : ''} onClick={() => changeUnits('cm')}>cm</button></div></div>
            <div className="dimension-grid">
              <DimensionInput label="Length (X)" value={dimensions.length} unit={units} onChange={(value) => setDimension('length', value)} />
              <DimensionInput label="Width (Y)" value={dimensions.width} unit={units} onChange={(value) => setDimension('width', value)} />
              <DimensionInput label="Thickness (Z)" value={dimensions.height} unit={units} onChange={(value) => setDimension('height', value)} />
              <label className="ratio-toggle"><span>Maintain aspect ratio</span><button className={`switch ${maintainAspect ? 'switch-on' : ''}`} aria-label="Toggle aspect ratio" aria-pressed={maintainAspect} onClick={toggleAspectRatio}><i /></button></label>
            </div>
            <RangeControl label="Overall scale" value={scale} min={10} max={300} suffix="%" onChange={(value) => { setScale(value); setModel(null) }} />
            <div className="effective-size"><span>Final size in millimeters</span><b>{actual.length.toFixed(1)} × {actual.width.toFixed(1)} × {actual.height.toFixed(1)} mm</b></div>
          </div>
          <div className="panel-section export-section">
            <SectionTitle icon={Download} title="Export model" />
            {model ? (
              <>
                <div className="export-summary"><span className="export-icon"><Box size={16} /></span><span><b>{projectName || 'Your 3D model'}</b><small>Binary STL · millimeters</small></span><Check className="export-check" size={15} /></div>
                <div className="export-mesh-stats"><span>Bounding box<strong>{model.dimensions.length.toFixed(2)} × {model.dimensions.width.toFixed(2)} × {model.dimensions.height.toFixed(2)} mm</strong></span><span>Triangles<strong>{model.triangleCount.toLocaleString()}</strong></span><span>Signed volume<strong>{model.validation.signedVolume.toFixed(2)} mm³</strong></span></div>
                <button className="button button-primary export-button" onClick={() => exportModel('stl')}><Download size={15} /> Download STL</button>
                <button className="button button-secondary export-button obj-button" onClick={() => exportModel('obj')}>Export OBJ <ArrowDownToLine size={14} /></button>
                <div className="mesh-health"><ShieldCheck size={14} /><span><b>Mesh validation</b><small>{model.validation.valid ? 'Watertight · oriented · no duplicate or degenerate faces' : model.validation.errors.join(' ')}</small></span><i className={model.validation.valid ? 'health-good' : 'health-warn'} /></div>
              </>
            ) : (
              <div className="export-empty"><Download size={18} /><b>No model to export yet</b><span>Create your 3D model to enable STL and OBJ downloads.</span></div>
            )}
          </div>
          <div className="panel-section save-section">
            <SectionTitle icon={Save} title="Save project" />
            <label className="project-name-input"><span>Project name</span><input value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="My silhouette model" maxLength={60} /></label>
            <button className="button button-secondary save-button" onClick={onSave} disabled={!imageUrl}><Save size={14} /> Save to recent projects</button>
            {saveMessage && <span className={saveError ? 'save-feedback save-error' : 'save-feedback'}>{saveError ? <CircleHelp size={12} /> : <Check size={12} />}{saveMessage}</span>}
          </div>
          {model && <div className="print-tip"><Sparkles size={14} /><span><b>Print tip</b><small>Flat-backed models print best with the broad face on the build plate.</small></span></div>}
        </aside>
      </div>
    </main>
  )
}

function Projects({ projects, onOpen, onDelete, onCreate }: {
  projects: Project[]; onOpen: (project: Project) => void; onDelete: (id: string) => void; onCreate: () => void
}) {
  return (
    <main className="projects-page">
      <div className="workspace-heading"><div><div className="eyebrow">YOUR LOCAL LIBRARY</div><h1>Recent projects</h1><p>Saved privately in this browser on this device.</p></div><button className="button button-primary" onClick={onCreate}><FilePlus2 size={15} /> New project</button></div>
      {projects.length === 0 ? (
        <div className="projects-empty"><div className="empty-art"><FolderOpen size={28} /></div><h2>No projects just yet</h2><p>Your saved models will show up here. Start with an image and save your settings as you go.</p><button className="button button-primary" onClick={onCreate}><Upload size={15} /> Start a new project</button></div>
      ) : (
        <div className="project-grid">{projects.map((project) => (
          <article className="project-card" key={project.id}>
            <div className="project-thumb"><img src={project.imageUrl} alt="" /><span className="project-thumb-badge"><Box size={12} /> 2D → 3D</span></div>
            <div className="project-card-content"><div className="project-card-title"><h3>{project.name}</h3><button className="icon-button delete-project" title="Delete project" onClick={() => onDelete(project.id)}><Trash2 size={15} /></button></div><span className="project-dim">{(project.dimensions.length * (project.units === 'cm' ? 10 : 1) * project.scale / 100).toFixed(1)} × {(project.dimensions.width * (project.units === 'cm' ? 10 : 1) * project.scale / 100).toFixed(1)} × {(project.dimensions.height * (project.units === 'cm' ? 10 : 1) * project.scale / 100).toFixed(1)} mm</span><div className="project-card-bottom"><span><Clock3 size={12} /> {new Date(project.updatedAt).toLocaleDateString()}</span><button className="text-button" onClick={() => onOpen(project)}>Open project <ArrowRight size={14} /></button></div></div>
          </article>
        ))}</div>
      )}
    </main>
  )
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The image could not be read.'))
    reader.onerror = () => reject(new Error('The image could not be read.'))
    reader.readAsDataURL(file)
  })
}

function shrinkForStorage(imageUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      try {
        const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) {
          throw new PipelineError(
            'project-image-encoding',
            'PROJECT_CANVAS_UNAVAILABLE',
            'The project image could not be prepared for local storage. Try another browser or a smaller image.',
            'A 2D context was unavailable while shrinking the project image.',
          )
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/webp', 0.82))
      } catch (error) {
        reject(wrapPipelineError(
          'project-image-encoding',
          error,
          'The project image could not be prepared for local storage. Try another browser or a smaller image.',
          'PROJECT_IMAGE_ENCODING_FAILED',
        ))
      }
    }
    image.onerror = () => reject(new PipelineError(
      'project-image-encoding',
      'PROJECT_IMAGE_DECODE_FAILED',
      'The project image could not be prepared for saving. Replace the image and try again.',
      'The browser could not decode the project image before storage encoding.',
    ))
    try {
      image.src = imageUrl
    } catch (error) {
      reject(wrapPipelineError(
        'project-image-encoding',
        error,
        'The project image could not be prepared for saving. Replace the image and try again.',
        'PROJECT_IMAGE_SOURCE_FAILED',
      ))
    }
  })
}

export default function App() {
  const [page, setPage] = useState<Page>('home')
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  const [processed, setProcessed] = useState<ProcessedImage | null>(null)
  const [busy, setBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiProgress, setAiProgress] = useState<AiSegmentationProgress | null>(null)
  const [aiMask, setAiMask] = useState<CachedAiMask | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [processError, setProcessError] = useState<string | null>(null)
  const [settings, setSettings] = useState<ImageSettings>(initialSettings)
  const [dimensions, setDimensions] = useState<Dimensions>({ length: 80, width: 60, height: 20 })
  const [viewReferences, setViewReferences] = useState<ViewReferences>(emptyViewReferences)
  const [builderMode, setBuilderMode] = useState<BuilderMode>('silhouette')
  const [profileSettings, setProfileSettings] = useState<ProfileSettings>({ rounding: 2, taper: 0 })
  const [units, setUnits] = useState<'mm' | 'cm'>('mm')
  const [scale, setScale] = useState(100)
  const [maintainAspect, setMaintainAspect] = useState(false)
  const [model, setModel] = useState<GeneratedModel | null>(null)
  const [outlineApproved, setOutlineApproved] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const [projectName, setProjectName] = useState('My 3D model')
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState(false)
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [pipelineError, setPipelineError] = useState<PipelineError | null>(null)
  const aiRequestId = useRef(0)
  const currentImageUrl = useRef(imageUrl)
  const currentCropKey = useRef(getCropKey(settings))
  currentImageUrl.current = imageUrl
  currentCropKey.current = getCropKey(settings)

  const presentPipelineError = useCallback<ReportPipelineFailure>((stage, error, userMessage, context) => {
    const failure = reportPipelineError(stage, error, userMessage, context)
    setPipelineError(failure)
    return failure
  }, [])
  const dismissPipelineError = useCallback(() => setPipelineError(null), [])

  useEffect(() => {
    try {
      setProjects(getProjects())
    } catch (error) {
      presentPipelineError(
        'project-load',
        error,
        'Saved projects could not be loaded. You can continue working, but recent project history may be unavailable.',
      )
    }
  }, [presentPipelineError])
  useEffect(() => {
    if (!imageUrl) {
      setProcessed(null)
      setProcessError(null)
      setBusy(false)
      setAiMask(null)
      setAiError(null)
      return
    }
    let active = true
    const activeAiMask = aiMask?.imageUrl === imageUrl && aiMask.cropKey === getCropKey(settings)
      ? aiMask
      : null
    setBusy(true)
    setProcessed(null)
    setModel(null)
    setOutlineApproved(false)
    setAiError(null)
    setProcessError(null)
    const processing = Promise.resolve().then(() => activeAiMask
      ? processSegmentationMask(activeAiMask.data, activeAiMask.width, activeAiMask.height, settings)
      : processImage(imageUrl, settings))
    processing.then((result) => {
      if (active) setProcessed(result)
    }).catch((error: unknown) => {
      if (active) {
        setProcessed(null)
        const failure = presentPipelineError(
          activeAiMask ? 'ai-seed-generation' : 'image-canvas',
          error,
          activeAiMask
            ? 'The AI mask could not be prepared as a printable seed. Adjust the mask cutoff or noise cleanup, or switch to threshold tracing.'
            : 'The image could not be converted into a clean outline. Adjust the image settings or try another file.',
          {
            source: activeAiMask ? 'local-ai' : 'threshold',
            threshold: settings.threshold,
            foreground: settings.polarity,
            cropPercent: settings.crop,
            cleanupLevel: settings.cleanup ?? 3,
          },
        )
        setProcessError(failure.userMessage)
        if (activeAiMask) setAiError(failure.userMessage)
      }
    }).finally(() => {
      if (active) setBusy(false)
    })
    return () => { active = false }
  }, [imageUrl, settings, aiMask, presentPipelineError])
  useEffect(() => () => { model?.geometry.dispose() }, [model])

  const runLocalAi = async () => {
    if (!imageUrl || aiBusy || busy) return
    const requestId = ++aiRequestId.current
    const sourceUrl = imageUrl
    const sourceSettings = settings
    const sourceCropKey = getCropKey(sourceSettings)
    setAiError(null)
    setAiBusy(true)
    setAiProgress({ phase: 'downloading', loadedBytes: 0 })
    setModel(null)
    setOutlineApproved(false)
    setProcessError(null)
    try {
      const pixels = await readCroppedImageData(sourceUrl, sourceSettings)
      if (requestId !== aiRequestId.current || currentImageUrl.current !== sourceUrl ||
        currentCropKey.current !== sourceCropKey) return
      const mask = await segmentForeground(pixels, (progress) => {
        if (requestId === aiRequestId.current && currentImageUrl.current === sourceUrl &&
          currentCropKey.current === sourceCropKey) setAiProgress(progress)
      })
      if (requestId !== aiRequestId.current || currentImageUrl.current !== sourceUrl ||
        currentCropKey.current !== sourceCropKey) return
      setAiMask({ ...mask, imageUrl: sourceUrl, cropKey: sourceCropKey })
    } catch (error) {
      if (requestId !== aiRequestId.current || currentImageUrl.current !== sourceUrl ||
        currentCropKey.current !== sourceCropKey) return
      const stage = error instanceof PipelineError
        ? error.stage
        : error instanceof AiSegmentationError
          ? error.stage
          : 'ai-seed-generation'
      const code = error instanceof PipelineError
        ? error.code
        : error instanceof AiSegmentationError
          ? error.code
          : undefined
      const userMessage = stage === 'ai-model-download'
        ? 'The local AI model could not be downloaded. Check your internet connection, then retry or use threshold tracing.'
        : stage === 'ai-model-initialization'
          ? 'The local AI model could not start in this browser. Try a current desktop browser or use threshold tracing.'
          : stage === 'ai-inference'
            ? 'The image could not be segmented by local AI. Try a tighter crop or use threshold tracing.'
            : 'A usable seed image could not be created from the AI result. Adjust the crop or use threshold tracing.'
      const classifiedError = error instanceof PipelineError
        ? error
        : new PipelineError(
          stage,
          code ?? `${stage.replace(/-/g, '_').toUpperCase()}_FAILED`,
          userMessage,
          error instanceof Error ? error.message : String(error),
          { cause: error },
        )
      const failure = presentPipelineError(
        stage,
        classifiedError,
        userMessage,
        { source: 'local-ai', code, cropRegion: JSON.stringify(sourceSettings.cropRegion ?? null) },
      )
      setAiError(failure.userMessage)
    } finally {
      if (requestId === aiRequestId.current) {
        setAiBusy(false)
        setAiProgress(null)
      }
    }
  }

  const useThresholdTracing = () => {
    aiRequestId.current++
    setAiBusy(false)
    setAiProgress(null)
    setAiMask(null)
    setAiError(null)
    setProcessed(null)
    setModel(null)
    setOutlineApproved(false)
  }

  const handleFile = async (file: File) => {
    setUploadError(null)
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      const failure = presentPipelineError(
        'upload-validation',
        new Error(`Unsupported MIME type: ${file.type || '(empty)'}`),
        'This file type is not supported. Choose a PNG, JPG, JPEG, or WebP image.',
        { mimeType: file.type || 'unknown' },
      )
      setUploadError(failure.userMessage)
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      const failure = presentPipelineError(
        'upload-validation',
        new Error(`Image size ${file.size} bytes exceeds the 15 MB limit.`),
        'This image is larger than 15 MB. Resize it and try again.',
        { fileSizeBytes: file.size },
      )
      setUploadError(failure.userMessage)
      return
    }
    try {
      const url = await readAsDataUrl(file)
      setFileName(file.name)
      setProjectName(file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'My 3D model')
      setActiveProjectId(null)
      setSettings((current) => ({ ...current, cropRegion: undefined }))
      setImageUrl(url)
      setAiMask(null)
      setAiError(null)
      aiRequestId.current++
      setAiBusy(false)
      setAiProgress(null)
      setProcessed(null)
      setModel(null)
      setOutlineApproved(false)
      setPage('workspace')
    } catch (error) {
      const failure = presentPipelineError(
        'upload-read',
        error,
        'The selected image could not be read. Check that the file is available and try again.',
        { fileSizeBytes: file.size, mimeType: file.type },
      )
      setUploadError(failure.userMessage)
    }
  }
  const handleViewReferenceUpload = async (role: ViewRole, file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
      const reason = !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
        ? `Unsupported MIME type: ${file.type || '(empty)'}.`
        : `Image size ${file.size} bytes exceeds the 15 MB limit.`
      const failure = presentPipelineError(
        'upload-validation',
        new Error(reason),
        file.size > 15 * 1024 * 1024
          ? 'This view image is larger than 15 MB. Resize it and try again.'
          : 'This view file type is not supported. Choose a PNG, JPG, JPEG, or WebP image.',
        { view: role, fileSizeBytes: file.size, mimeType: file.type || 'unknown' },
      )
      setUploadError(failure.userMessage)
      return
    }
    try {
      const imageUrl = await readAsDataUrl(file)
      setViewReferences((current) => ({
        ...current,
        [role]: { imageUrl, name: file.name },
      }))
      setUploadError(null)
    } catch (error) {
      const failure = presentPipelineError(
        'upload-read',
        error,
        `The ${role} view could not be read. Check the file and try again.`,
        { view: role, fileSizeBytes: file.size, mimeType: file.type },
      )
      setUploadError(failure.userMessage)
    }
  }
  const useViewReference = (reference: ViewReference) => {
    aiRequestId.current++
    setAiBusy(false)
    setAiProgress(null)
    setAiMask(null)
    setAiError(null)
    setActiveProjectId(null)
    setImageUrl(reference.imageUrl)
    setFileName(reference.name)
    setSettings((current) => ({ ...current, cropRegion: reference.cropRegion }))
    setModel(null)
    setOutlineApproved(false)
    setProcessError(null)
    setUploadError(null)
    setPage('workspace')
  }
  const removeViewReference = (role: ViewRole) => {
    setViewReferences((current) => ({
      ...current,
      [role]: null,
    }))
  }
  const renameViewReference = (role: ViewRole, newName: string) => {
    setViewReferences((current) => {
      const ref = current[role]
      if (!ref) return current
      return {
        ...current,
        [role]: { ...ref, name: newName },
      }
    })
  }
  const removeImage = () => {
    aiRequestId.current++
    setAiBusy(false)
    setAiProgress(null)
    setAiMask(null)
    setAiError(null)
    setImageUrl(null)
    setFileName('')
    setProcessed(null)
    setModel(null)
    setOutlineApproved(false)
    setProcessError(null)
    setUploadError(null)
  }

  // Incremental auto-save hook
  useEffect(() => {
    let timeoutId: NodeJS.Timeout
    let isMounted = true

    const autoSave = async () => {
      if (imageUrl && !isExporting.current) {
        await saveCurrentProject()
      }
      if (isMounted) {
        timeoutId = setTimeout(autoSave, 2 * 60 * 1000) // 2 minutes
      }
    }

    autoSave()
    return () => {
      isMounted = false
      clearTimeout(timeoutId)
    }
  }, [imageUrl])

  const saveCurrentProject = async () => {
    if (!imageUrl) return
    setSaveMessage('')
    setSaveError(false)
    try {
      const projectId = activeProjectId ?? crypto.randomUUID()
      const storedImage = await shrinkForStorage(imageUrl)
      const existingProjects = getProjects()
      const existingProjectIndex = existingProjects.findIndex((p) => p.id === projectId)

      let version = 1
      let exportHistory: typeof project.exportHistory = []

      if (existingProjectIndex >= 0) {
        const existingProject = existingProjects[existingProjectIndex]
        version = (existingProject.version ?? 1) + 1
        exportHistory = existingProject.exportHistory ?? []
      }

      const project: Project = {
        id: projectId,
        name: projectName.trim() || 'Untitled project',
        imageUrl: storedImage,
        dimensions,
        units,
        scale,
        maintainAspect,
        imageSettings: settings,
        builderMode,
        profileSettings,
        updatedAt: Date.now(),
        version,
        exportHistory,
      }
      const savedProjects = saveProject(project)
      setActiveProjectId(project.id)
      setProjects(savedProjects)
      setSaveMessage('Saved to your projects')
      window.setTimeout(() => setSaveMessage(''), 3500)
    } catch (error) {
      const failure = presentPipelineError(
        'project-storage',
        error,
        'The project could not be saved in this browser. Check available storage and try again.',
        { operation: 'save', units, scale },
      )
      setSaveError(true)
      setSaveMessage(failure.userMessage)
    }
  }
  const openProject = (project: Project) => {
    aiRequestId.current++
    setAiBusy(false)
    setAiProgress(null)
    setAiMask(null)
    setAiError(null)
    setViewReferences(emptyViewReferences)
    setActiveProjectId(project.id)
    setImageUrl(project.imageUrl)
    setFileName(project.name)
    setProjectName(project.name)
    setDimensions(project.dimensions)
    setUnits(project.units)
    setScale(project.scale)
    setMaintainAspect(project.maintainAspect)
    setBuilderMode(project.builderMode ?? 'silhouette')
    setProfileSettings(project.profileSettings ?? { rounding: 2, taper: 0 })
    setSettings(project.imageSettings)
    setModel(null)
    setOutlineApproved(false)
    setPage('workspace')
  }
  const removeProject = (id: string) => {
    try {
      const updated = deleteProject(id)
      setProjects(updated)
      if (activeProjectId === id) setActiveProjectId(null)
    } catch (error) {
      presentPipelineError(
        'project-storage',
        error,
        'The project could not be deleted from this browser. Check browser storage permissions and try again.',
        { operation: 'delete' },
      )
    }
  }

  const exportProject = () => {
    const projects = getProjects()
    const activeProject = projects.find((p) => p.id === activeProjectId)
    if (!activeProject) return

    const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(activeProject, null, 2))}`
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = `${activeProject.name.replace(/[^a-z0-9-_]+/gi, '-') || 'project'}.json`
    document.body.append(link)
    link.click()
    document.body.removeChild(link)
  }

  const importProject = async (file: File) => {
    try {
      const text = await file.text()
      const imported = JSON.parse(text) as Project
      if (!isProject(imported)) {
        throw new Error('Invalid project data format.')
      }
      const projectId = crypto.randomUUID()
      const storedImage = await shrinkForStorage(imported.imageUrl)
      const project: Project = {
        id: projectId,
        name: imported.name,
        imageUrl: storedImage,
        dimensions: imported.dimensions,
        units: imported.units,
        scale: imported.scale,
        maintainAspect: imported.maintainAspect,
        imageSettings: imported.imageSettings,
        builderMode: imported.builderMode,
        profileSettings: imported.profileSettings,
        updatedAt: Date.now(),
        version: 1,
        exportHistory: [],
      }
      const savedProjects = saveProject(project)
      setProjects(savedProjects)
      setActiveProjectId(project.id)
      setProjectName(project.name)
      setImageUrl(project.imageUrl)
      setFileName(project.name)
      setDimensions(project.dimensions)
      setUnits(project.units)
      setScale(project.scale)
      setMaintainAspect(project.maintainAspect)
      setBuilderMode(project.builderMode ?? 'silhouette')
      setProfileSettings(project.profileSettings ?? { rounding: 2, taper: 0 })
      setSettings(project.imageSettings)
      setViewReferences(emptyViewReferences)
      setModel(null)
      setOutlineApproved(false)
      setPage('workspace')
    } catch (error) {
      presentPipelineError(
        'project-storage',
        error,
        'The project could not be imported. Check the file format and try again.',
        { operation: 'import' },
      )
    }
  }

  const createProject = () => {
    removeImage()
    setActiveProjectId(null)
    setProjectName('My 3D model')
    setViewReferences(emptyViewReferences)
    setBuilderMode('silhouette')
    setProfileSettings({ rounding: 2, taper: 0 })
    setPage('workspace')
  }

  return (
    <div className="app-shell">
      <Header page={page} onNavigate={setPage} />
      {page === 'home' && <Landing onStart={() => setPage('workspace')} onProjects={() => setPage('projects')} projects={projects} />}
      {page === 'workspace' && <Workspace
        imageUrl={imageUrl} fileName={fileName} processed={processed} busy={busy} processError={processError || uploadError}
        aiBusy={aiBusy} aiProgress={aiProgress} aiError={aiError} aiSeedActive={Boolean(
          aiMask && aiMask.imageUrl === imageUrl && aiMask.cropKey === getCropKey(settings),
        )}
        onRunAi={runLocalAi} onUseThreshold={useThresholdTracing}
        references={viewReferences} onReferenceUpload={handleViewReferenceUpload}
        onUseReference={useViewReference} onCaptureCrop={captureViewCrop}
        settings={settings} setSettings={setSettings} onFile={handleFile} onRemove={removeImage}
        outlineApproved={outlineApproved} setOutlineApproved={setOutlineApproved}
        builderMode={builderMode} setBuilderMode={setBuilderMode}
        profile={profileSettings} setProfile={setProfileSettings}
        dimensions={dimensions} setDimensions={setDimensions} units={units} setUnits={(unit) => { setUnits(unit); setModel(null) }}
        scale={scale} setScale={setScale} maintainAspect={maintainAspect} setMaintainAspect={setMaintainAspect}
        model={model} setModel={setModel} onSave={saveCurrentProject} projectName={projectName}
        setProjectName={setProjectName} saveMessage={saveMessage} saveError={saveError}
        onPipelineError={presentPipelineError}
      />}
      {page === 'projects' && <Projects projects={projects} onOpen={openProject} onDelete={removeProject} onCreate={createProject} />}
      <Footer />
      {pipelineError && <ErrorDialog error={pipelineError} onDismiss={dismissPipelineError} />}
    </div>
  )
}
