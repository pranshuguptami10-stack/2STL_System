'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, LoaderCircle, RefreshCw, X } from 'lucide-react'
import type { PolledJob } from '../src/hooks/useJobPolling'

type ExportPanelProps = {
  job: PolledJob
  onClose: () => void
  onRetryStarted: (jobId: string) => void
  onNotify: (message: string, type: 'success' | 'error') => void
}

const formats = [
  { key: 'glb', label: '.GLB', audience: 'Web / Blender', description: 'Binary glTF with mesh and material data.' },
  { key: 'fbx', label: '.FBX', audience: 'Unity / Unreal', description: 'Common interchange format for game engines.' },
  { key: 'obj', label: '.OBJ', audience: 'Universal', description: 'Widely supported mesh format for 3D tools.' },
  { key: 'stl', label: '.STL', audience: '3D Printing', description: 'Triangle mesh ready to import into a slicer.' },
] as const

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function metadataSize(job: PolledJob, key: string) {
  const values = job.metadata?.assetSizesBytes
  if (!values || typeof values !== 'object') return null
  const value = (values as Record<string, unknown>)[key] ?? (values as Record<string, unknown>)[`${key}Url`]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function getWatertight(job: PolledJob) {
  const value = job.metadata?.watertight ?? job.metadata?.manifold
  return typeof value === 'boolean' ? value : null
}

export default function ExportPanel({ job, onClose, onRetryStarted, onNotify }: ExportPanelProps) {
  const [sizes, setSizes] = useState<Record<string, number>>({})
  const [retrying, setRetrying] = useState(false)
  const watertight = getWatertight(job)

  useEffect(() => {
    const controller = new AbortController()
    for (const { key } of formats) {
      const url = job.assets[`${key}Url`]
      if (!url || metadataSize(job, key) !== null) continue
      void fetch(url, { method: 'HEAD', mode: 'cors', signal: controller.signal })
        .then((response) => {
          const length = Number(response.headers.get('content-length'))
          if (response.ok && Number.isFinite(length) && length >= 0) {
            setSizes((current) => ({ ...current, [key]: length }))
          }
        })
        .catch(() => undefined)
    }
    return () => controller.abort()
  }, [job.assets, job.metadata])

  const retry = async () => {
    if (retrying) return
    setRetrying(true)
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/retry`, { method: 'POST' })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'We couldn’t restart this generation.')
      onNotify('Retry started. We’ll update the preview as soon as it’s ready.', 'success')
      onRetryStarted(job.id)
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'We couldn’t restart this generation. Please try again.', 'error')
    } finally {
      setRetrying(false)
    }
  }

  return (
    <aside className="export-drawer" role="dialog" aria-modal="true" aria-labelledby="export-drawer-title">
      <header className="export-drawer-header">
        <div><span className="job-progress-eyebrow">YOUR FILES</span><h2 id="export-drawer-title">Export model</h2></div>
        <button className="icon-button" aria-label="Close export panel" onClick={onClose}><X size={16} /></button>
      </header>
      {job.status === 'FAILED' && (
        <div className="export-failed-note" role="status">
          <AlertTriangle size={15} />
          <span><strong>This generation didn’t finish.</strong><small>{job.errorMessage || 'Try again to restart the generation.'}</small></span>
        </div>
      )}
      <div className="export-format-list">
        {formats.map(({ key, label, audience, description }) => {
          const url = job.assets[`${key}Url`]
          const size = metadataSize(job, key) ?? sizes[key]
          return (
            <article className={`export-format-card ${url ? '' : 'export-format-unavailable'}`} key={key}>
              <div className="export-format-topline">
                <span className="export-format-icon">{label.replace('.', '')}</span>
                <span className="export-format-audience">{audience}</span>
              </div>
              <h3>{label}</h3>
              <p>{description}</p>
              <div className="export-format-meta">
                <span>{url ? (size === undefined || size === null ? 'Size unavailable' : formatBytes(size)) : 'Not generated'}</span>
                <span className={`watertight-badge ${watertight === true ? 'is-watertight' : watertight === false ? 'is-open' : ''}`}>
                  {watertight === true ? <CheckCircle2 size={11} /> : watertight === false ? <AlertTriangle size={11} /> : null}
                  {watertight === true ? 'Watertight' : watertight === false ? 'Needs repair' : 'Not checked'}
                </span>
              </div>
              {url ? (
                <a className="export-download-button" href={url} download target="_blank" rel="noopener noreferrer"
                  onClick={() => onNotify(`${label} download is starting.`, 'success')}>
                  <Download size={13} /> Download {label}
                </a>
              ) : <button className="export-download-button" disabled title="This format was not included in the job result."><Download size={13} /> Unavailable</button>}
            </article>
          )
        })}
      </div>
      {job.status === 'FAILED' && (
        <button className="export-retry-button" type="button" onClick={retry} disabled={retrying}>
          {retrying ? <LoaderCircle className="submit-spinner" size={14} /> : <RefreshCw size={14} />}
          {retrying ? 'Retrying…' : 'Retry generation'}
        </button>
      )}
      <p className="export-drawer-footnote">Watertightness is based on the mesh validation report. Confirm dimensions and print settings in your target app before manufacturing.</p>
    </aside>
  )
}
