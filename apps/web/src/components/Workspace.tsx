'use client'

import { useRef, useState } from 'react'
import {
  Box, ChevronDown, ChevronRight, CircleHelp, FileImage, ImagePlus,
  Layers3, Move3D, PanelLeftClose, RotateCcw, ScanLine, SlidersHorizontal,
  Sparkles, Upload,
} from 'lucide-react'
import ViewerIsland from './ViewerIsland'

export default function Workspace() {
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [threshold, setThreshold] = useState(142)
  const [thickness, setThickness] = useState(4)
  const [dragging, setDragging] = useState(false)

  const acceptFile = (file?: File) => {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return
    setFileName(file.name)
  }

  return (
    <main className="studio-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><Box size={17} strokeWidth={2.2} /></div>
          <span>image<span className="brand-accent">2</span>print</span>
          <span className="studio-tag">STUDIO</span>
        </div>
        <div className="topbar-center"><span className="status-dot" /> Local workspace <span className="topbar-divider">/</span> Untitled project</div>
        <div className="topbar-actions">
          <button className="icon-button" aria-label="Help"><CircleHelp size={17} /></button>
          <button className="button button-subtle"><RotateCcw size={14} /> Reset</button>
          <button className="button button-primary" disabled><Layers3 size={15} /> Export model</button>
          <button className="avatar" aria-label="Account">JD</button>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="control-rail" aria-label="Model controls">
          <div className="rail-heading">
            <div><span className="eyebrow">WORKSPACE</span><h1>Build your model</h1></div>
            <button className="icon-button" aria-label="Collapse controls"><PanelLeftClose size={16} /></button>
          </div>

          <section className="control-section">
            <div className="section-title"><span className="section-index">01</span><div><h2>Source image</h2><p>Start with a clear silhouette</p></div><ChevronDown size={15} /></div>
            <button
              className={`upload-card ${dragging ? 'upload-card-active' : ''}`}
              onClick={() => fileInput.current?.click()}
              onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); acceptFile(event.dataTransfer.files[0]) }}
            >
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => acceptFile(event.target.files?.[0])} />
              <span className="upload-icon">{fileName ? <FileImage size={20} /> : <ImagePlus size={20} />}</span>
              <span className="upload-copy"><strong>{fileName || 'Drop an image or browse'}</strong><small>{fileName ? 'Image selected · Click to replace' : 'PNG, JPG, or WebP · Max 15 MB'}</small></span>
              <Upload size={15} className="upload-action" />
            </button>
            <div className="helper-note"><Sparkles size={13} /><span>High contrast images give the cleanest results.</span></div>
          </section>

          <section className="control-section">
            <div className="section-title"><span className="section-index">02</span><div><h2>Prepare silhouette</h2><p>Adjust how the image is traced</p></div><ChevronDown size={15} /></div>
            <div className="field-heading"><label htmlFor="threshold">Threshold</label><output>{threshold}</output></div>
            <input id="threshold" className="range-input" type="range" min="0" max="255" value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} />
            <div className="range-labels"><span>Fine detail</span><span>Simpler shape</span></div>
            <button className="ai-button" disabled><Sparkles size={15} /><span><strong>Segment with local AI</strong><small>Optional · Runs on this device</small></span><ChevronRight size={15} /></button>
          </section>

          <section className="control-section dimensions-section">
            <div className="section-title"><span className="section-index">03</span><div><h2>Model dimensions</h2><p>Set the finished size in millimeters</p></div><ChevronDown size={15} /></div>
            <div className="dimension-fields">
              <label><span>Length <small>X</small></span><div><input type="number" defaultValue="80" min="0.1" /><em>mm</em></div></label>
              <label><span>Width <small>Y</small></span><div><input type="number" defaultValue="60" min="0.1" /><em>mm</em></div></label>
              <label><span>Thickness <small>Z</small></span><div><input type="number" value={thickness} min="0.1" onChange={(event) => setThickness(Number(event.target.value))} /><em>mm</em></div></label>
            </div>
            <label className="toggle-row"><input type="checkbox" defaultChecked /><span className="toggle-track" /><span>Maintain aspect ratio</span></label>
          </section>

          <section className="control-section profile-section">
            <div className="section-title"><span className="section-index">04</span><div><h2>Shape profile</h2><p>Refine the edge of your extrusion</p></div><ChevronDown size={15} /></div>
            <div className="profile-options"><button className="profile-option selected"><Box size={15} /><span>Flat</span></button><button className="profile-option"><Move3D size={15} /><span>Rounded</span></button><button className="profile-option"><ScanLine size={15} /><span>Tapered</span></button></div>
            <button className="advanced-row"><SlidersHorizontal size={14} /> Advanced settings <ChevronRight size={14} /></button>
          </section>

          <footer className="rail-footer"><span className="privacy-indicator" /><span>Images stay on your device</span><button aria-label="Privacy details"><CircleHelp size={14} /></button></footer>
        </aside>

        <section className="viewport-panel" aria-label="3D model preview">
          <div className="viewport-topline"><div className="viewport-label"><span className="live-mark" /> MODEL PREVIEW</div><div className="viewport-tools"><button className="view-chip active"><Box size={13} /> Solid</button><button className="view-chip"><ScanLine size={13} /> Wireframe</button><span className="tool-separator" /><button className="icon-button" aria-label="View settings"><SlidersHorizontal size={15} /></button></div></div>
          <ViewerIsland />
          <div className="viewport-caption"><span><Move3D size={13} /> Drag to orbit <i /> Scroll to zoom</span><span className="sample-indicator"><span /> Sample model loaded</span></div>
          <div className="viewport-bottom"><div className="orientation"><span className="axis x-axis">X</span><span className="axis y-axis">Y</span><span className="axis z-axis">Z</span><span className="axis-origin" /></div><div className="scene-status"><span>Perspective</span><i /><span>Studio lighting</span><i /><span>Grid: 10 mm</span></div></div>
          <div className="empty-state-card"><div className="empty-state-icon"><ImagePlus size={16} /></div><span><strong>Your workspace is ready</strong><small>Upload an image to begin shaping your model.</small></span><button onClick={() => fileInput.current?.click()}>Upload image <ChevronRight size={14} /></button></div>
        </section>
      </div>
    </main>
  )
}
