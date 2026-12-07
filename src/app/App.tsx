import { useEffect, useMemo, useState } from 'react'
import { Download, ImagePlus, Box, FolderOpen, Trash2, Check, RotateCcw } from 'lucide-react'
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { Mesh } from 'three'
import { ModelViewer } from '../components/ModelViewer'
import { processImage, readCroppedImageData, validateImageFile } from '../features/image-processing/imageProcessing'
import { segmentForeground, type AiSegmentationProgress } from '../features/image-processing/aiSegmentation'
import { generateModel, generateProfileModel, validateMesh } from '../features/modeling/geometry'
import { deleteProject, getProjects, saveProject } from '../features/projects/projects'
import type { Dimensions, ImageSettings, PreparedImage, Project } from '../shared/types'

const initialSettings: ImageSettings = { brightness: 0, contrast: 0, threshold: 150, polarity: 'auto', invert: false, crop: 0, cleanup: 2 }
const initialDimensions: Dimensions = { length: 80, width: 60, height: 4 }

async function shrinkForStorage(source: string) {
  const image = new Image(); image.src = source; await image.decode()
  const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare this image for local project storage.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.86)
}

export default function App() {
  const [source, setSource] = useState('')
  const [fileName, setFileName] = useState('')
  const [prepared, setPrepared] = useState<PreparedImage | null>(null)
  const [aiMaskSource, setAiMaskSource] = useState('')
  const [aiProgress, setAiProgress] = useState<AiSegmentationProgress | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [settings, setSettings] = useState(initialSettings)
  const [dimensions, setDimensions] = useState(initialDimensions)
  const [builderMode, setBuilderMode] = useState<'silhouette' | 'multi-view'>('silhouette')
  const [profile, setProfile] = useState({ rounding: 2, taper: 0 })
  const [model, setModel] = useState<ReturnType<typeof generateModel> | null>(null)
  const [approved, setApproved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  useEffect(() => { try { setProjects(getProjects()) } catch { setProjects([]) } }, [])
  useEffect(() => {
    let active = true
    setApproved(false); setModel(null)
    if (!source) { setPrepared(null); return }
    setBusy(true); setError('')
    processImage(aiMaskSource || source, settings).then((result) => { if (active) setPrepared(result) }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Image preparation failed.') }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [source, settings, aiMaskSource])

  const upload = async (file?: File) => {
    if (!file) return
    try {
      validateImageFile(file)
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read this image.'))
        reader.onerror = () => reject(new Error('Could not read this image.'))
        reader.readAsDataURL(file)
      })
      setFileName(file.name); setSource(image); setAiMaskSource(''); setActiveProjectId(null); setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Image upload failed.') }
  }
  const runLocalAi = async () => {
    if (!source || aiBusy) return
    setAiBusy(true); setError(''); setAiProgress({ phase: 'downloading', loadedBytes: 0 })
    try {
      const pixels = await readCroppedImageData(source, settings)
      const result = await segmentForeground(pixels, setAiProgress)
      const canvas = document.createElement('canvas'); canvas.width = result.width; canvas.height = result.height
      const context = canvas.getContext('2d')!
      const image = context.createImageData(result.width, result.height)
      for (let i = 0; i < result.data.length; i++) image.data.set([result.data[i], result.data[i], result.data[i], 255], i * 4)
      context.putImageData(image, 0, 0)
      setSettings((current) => ({ ...current, threshold: 128, invert: true }))
      setAiMaskSource(canvas.toDataURL('image/png'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Local AI segmentation failed. You can continue with threshold tracing.')
    } finally { setAiBusy(false); setAiProgress(null) }
  }
  const create = () => {
    if (!prepared || !approved) return
    try {
      const result = builderMode === 'multi-view'
        ? generateProfileModel(prepared.contours, dimensions, profile)
        : generateModel(prepared.contours, dimensions)
      setModel(result); setError('')
    } catch (reason) { setModel(null); setError(reason instanceof Error ? reason.message : 'Model generation failed.') }
  }
  const exportFile = (format: 'stl' | 'obj') => {
    if (!model) return
    const check = validateMesh(model.geometry)
    if (!check.valid) { setError(check.errors.join(' ') || 'Mesh validation failed.'); return }
    try {
      const object = new Mesh(model.geometry)
      const output = format === 'stl' ? new STLExporter().parse(object, { binary: true }) : new OBJExporter().parse(object)
      const blob = new Blob([output as BlobPart], { type: format === 'stl' ? 'model/stl' : 'text/plain' })
      const href = URL.createObjectURL(blob), link = document.createElement('a')
      link.href = href; link.download = `${fileName.replace(/\.[^.]+$/, '') || 'image2print'}.${format}`; link.click(); URL.revokeObjectURL(href)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Export failed.') }
  }
  const save = async () => {
    if (!source) return
    try {
      const imageUrl = await shrinkForStorage(source)
      const project: Project = { id: activeProjectId ?? crypto.randomUUID(), name: fileName || 'My 3D model', imageUrl, dimensions, units: 'mm', scale: 100, maintainAspect: false, imageSettings: settings, builderMode, profileSettings: profile, updatedAt: Date.now() }
      const next = saveProject(project); setProjects(next); setNotice('Project saved on this device.'); window.setTimeout(() => setNotice(''), 2500)
      setActiveProjectId(project.id)
    } catch { setError('Could not save this project. Browser storage may be full or unavailable.') }
  }
  const open = (project: Project) => { setSource(project.imageUrl); setFileName(project.name); setActiveProjectId(project.id); setDimensions(project.dimensions); setSettings(project.imageSettings); setBuilderMode(project.builderMode ?? 'silhouette'); setProfile(project.profileSettings ?? { rounding: 2, taper: 0 }); setAiMaskSource(''); setApproved(false); setModel(null) }
  const maskUrl = prepared?.maskPreviewUrl
  const actualBounds = useMemo(() => model?.dimensions, [model])

  return <main className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">2</span><span>Image<span className="brand-accent">2</span>Print</span></a><span className="local-badge"><span /> Processed locally on your device</span></header>
    <section className="intro"><div><div className="eyebrow">IMAGE TO PRINTABLE MODEL</div><h1>Turn a picture into<br /><em>a 3D print.</em></h1><p>Prepare a clean silhouette, set real dimensions, and export a validated model.</p></div><div className="step-line"><span className="active"><b>1</b> Prepare</span><i /><span className={approved ? 'active' : ''}><b>2</b> Model</span><i /><span className={model ? 'active' : ''}><b>3</b> Export</span></div></section>
    <section className="workspace">
      <aside className="controls">
        <div className="section-head"><span className="number">01</span><div><h2>Prepare your image</h2><p>Choose a clear, high-contrast subject</p></div></div>
        <label className="upload-box">
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => upload(event.target.files?.[0])} />
          {source ? <><img src={source} alt="Selected source" /><span className="upload-label"><ImagePlus size={15} /> Replace image</span></> : <><ImagePlus size={22} /><strong>Drop an image here</strong><span>or browse files · PNG, JPG, WebP · up to 15 MB</span></>}
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        {source && <>
          <div className="control-label"><span>Silhouette threshold</span><output>{settings.threshold}</output></div>
          <input type="range" min="0" max="255" value={settings.threshold} onChange={(e) => setSettings({ ...settings, threshold: Number(e.target.value) })} aria-label="Silhouette threshold" />
          <div className="range-ends"><span>More detail</span><span>Less detail</span></div>
          <label className="check-row"><input type="checkbox" checked={settings.invert} onChange={(e) => setSettings({ ...settings, invert: e.target.checked })} /> Invert foreground/background</label>
          {!aiMaskSource && <label className="select-row">Foreground polarity<select value={settings.polarity} onChange={(e) => setSettings({ ...settings, polarity: e.target.value as ImageSettings['polarity'] })}><option value="auto">Auto detect</option><option value="dark">Dark object</option><option value="light">Light object</option></select></label>}
          <label className="select-row">Builder mode<select value={builderMode} onChange={(e) => { setBuilderMode(e.target.value as 'silhouette' | 'multi-view'); setModel(null) }}><option value="silhouette">Silhouette extrusion</option><option value="multi-view">Multi-view profile approximation</option></select></label>
          <div className="extra-settings">
            <label>Brightness <input type="range" min="-100" max="100" value={settings.brightness} onChange={(e) => setSettings({ ...settings, brightness: Number(e.target.value) })} /></label>
            <label>Contrast <input type="range" min="-100" max="100" value={settings.contrast} onChange={(e) => setSettings({ ...settings, contrast: Number(e.target.value) })} /></label>
            <label>Noise cleanup <input type="range" min="0" max="10" value={settings.cleanup} onChange={(e) => setSettings({ ...settings, cleanup: Number(e.target.value) })} /></label>
          </div>
          {builderMode === 'multi-view' && <div className="extra-settings"><label>Edge rounding <input type="range" min="0" max="10" step="0.1" value={profile.rounding} onChange={(e) => { setProfile({ ...profile, rounding: Number(e.target.value) }); setModel(null) }} /></label><label>Taper across thickness <input type="range" min="-0.3" max="0.3" step="0.01" value={profile.taper} onChange={(e) => { setProfile({ ...profile, taper: Number(e.target.value) }); setModel(null) }} /></label><p className="honesty">The selected view defines the model footprint. Additional views are reference images; this mode does not fuse them into a scan.</p></div>}
          <div className="ai-actions"><button className="button button-light" disabled={aiBusy} onClick={runLocalAi}>{aiBusy ? 'Preparing local AI…' : 'Create seed with local AI'}</button>{aiProgress && <span>{aiProgress.phase === 'downloading' ? `Downloading model${aiProgress.totalBytes ? ` · ${Math.round((aiProgress.loadedBytes ?? 0) / aiProgress.totalBytes * 100)}%` : ''}` : aiProgress.phase === 'loading' ? 'Loading local model…' : 'Segmenting image…'}</span>}{aiMaskSource && <button className="text-button" onClick={() => { setAiMaskSource(''); setSettings((current) => ({ ...current, invert: false })) }}>Switch to threshold tracing</button>}</div>
          {busy && <p className="status">Preparing your silhouette…</p>}
          {maskUrl && !busy && <div className="mask-review"><div className="mask-title">Prepared silhouette <span>REVIEW</span></div><img src={maskUrl} alt="Black and white mask that will be extruded" /><p>White areas become solid; black areas remain empty.</p><button className={approved ? 'button approved' : 'button button-light'} onClick={() => setApproved(!approved)}>{approved ? <><Check size={16} /> Silhouette approved</> : 'Approve silhouette for 3D'}</button></div>}
        </>}
        <div className="divider" />
        <div className="section-head compact"><span className="number">02</span><div><h2>Set model size</h2><p>Measurements are in millimeters</p></div></div>
        <div className="dimension-grid">{([['Length (X)', 'length'], ['Width (Y)', 'width'], ['Thickness (Z)', 'height']] as const).map(([label, key]) => <label key={key} className="dimension-input"><span>{label}</span><div><input type="number" min="0.1" max="2000" step="0.1" value={dimensions[key]} onChange={(e) => { setDimensions({ ...dimensions, [key]: Number(e.target.value) }); setModel(null) }} /><small>mm</small></div></label>)}</div>
        <button className="button button-primary create-button" disabled={!approved || busy} onClick={create}><Box size={17} /> Create 3D model</button>
        <p className="honesty">This creates a single-view silhouette extrusion. It does not infer hidden depth or fuse multiple views.</p>
      </aside>
      <section className="preview-column"><div className="preview-header"><div><span className="number">PREVIEW</span><h2>Your 3D model</h2></div><span className="preview-tag">LIVE VIEW</span></div><ModelViewer geometry={model?.geometry ?? null} />
        {model && <div className="model-meta"><span>{model.triangleCount.toLocaleString()} triangles</span><span>{actualBounds?.length} × {actualBounds?.width} × {actualBounds?.height} mm</span><span className="valid"><Check size={14} /> Mesh validated</span></div>}
        <div className="export-row"><div><strong>Ready when you are</strong><span>STL units are millimeters</span></div><button className="button button-primary" disabled={!model} onClick={() => exportFile('stl')}><Download size={16} /> Download STL</button><button className="button button-outline" disabled={!model} onClick={() => exportFile('obj')}>OBJ</button></div>
      </section>
    </section>
    <section className="projects"><div className="projects-title"><FolderOpen size={17} /><strong>Recent projects</strong><span>Saved in this browser</span>{source && <button className="text-button" onClick={save}>Save current project</button>}{notice && <small>{notice}</small>}</div>{projects.length ? <div className="project-list">{projects.map((project) => <article key={project.id}><button onClick={() => open(project)}><img src={project.imageUrl} alt="" /><span>{project.name}</span></button><button className="delete" aria-label={`Delete ${project.name}`} onClick={() => { const next = deleteProject(project.id); setProjects(next) }}><Trash2 size={14} /></button></article>)}</div> : <div className="empty-projects"><span>Your saved projects will appear here.</span></div>}</section>
    <footer><span>Image2Print</span><span>Your images stay on your device.</span><button className="text-button" onClick={() => { setSource(''); setPrepared(null); setModel(null); setApproved(false); setFileName(''); setError('') }}><RotateCcw size={13} /> Start over</button></footer>
  </main>
}
