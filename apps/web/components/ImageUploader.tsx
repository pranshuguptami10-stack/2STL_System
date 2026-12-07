'use client'

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { FileImage, ImagePlus, LoaderCircle, Sparkles, Upload, X } from 'lucide-react'

export type ImagePreset = 'game_asset' | '3d_print'

const MAX_FILE_SIZE = 10 * 1024 * 1024
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

type ImageUploaderProps = {
  onJobCreated?: (jobId: string) => void
}

type UploadUrlResponse = {
  objectKey: string
  uploadUrl: string
  method: 'PUT'
  headers: Record<string, string>
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export default function ImageUploader({ onJobCreated }: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [preset, setPreset] = useState<ImagePreset>('3d_print')
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [jobId, setJobId] = useState('')

  useEffect(() => {
    if (!file) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const chooseFile = (candidate?: File) => {
    if (!candidate) return
    setMessage('')
    setJobId('')
    if (!ALLOWED_TYPES.has(candidate.type)) {
      setFile(null)
      setMessage('Choose a PNG, JPG, or WebP image.')
      return
    }
    if (candidate.size > MAX_FILE_SIZE) {
      setFile(null)
      setMessage('This image is over 10 MB. Choose a smaller file.')
      return
    }
    setFile(candidate)
  }

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    chooseFile(event.target.files?.[0])
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    chooseFile(event.dataTransfer.files[0])
  }

  const submit = async () => {
    if (!file || submitting) return
    setSubmitting(true)
    setMessage('')
    setJobId('')
    try {
      const uploadResponse = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, contentType: file.type }),
      })
      const uploadDetails = await uploadResponse.json() as UploadUrlResponse & { error?: string }
      if (!uploadResponse.ok) throw new Error(uploadDetails.error || 'Could not prepare the image upload.')

      const storageResponse = await fetch(uploadDetails.uploadUrl, {
        method: uploadDetails.method,
        headers: uploadDetails.headers,
        body: file,
      })
      if (!storageResponse.ok) throw new Error('The image could not be uploaded to storage.')

      const jobResponse = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ inputImageKey: uploadDetails.objectKey, preset }),
      })
      const result = await jobResponse.json() as { id?: string; error?: string }
      if (!jobResponse.ok || !result.id) throw new Error(result.error || 'Could not create the conversion job.')
      setJobId(result.id)
      setMessage('Your image is uploaded and the job is queued.')
      onJobCreated?.(result.id)
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="image-uploader">
      <div
        className={`image-dropzone ${dragging ? 'image-dropzone-active' : ''} ${file ? 'image-dropzone-filled' : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Choose an image to upload"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleInput} />
        {previewUrl ? (
          <>
            <img className="image-preview" src={previewUrl} alt={`Preview of ${file?.name}`} />
            <span className="image-preview-shade" />
            <span className="image-file-caption"><FileImage size={13} />{file?.name}</span>
            <button className="image-clear-button" type="button" aria-label="Remove selected image" onClick={(event) => { event.stopPropagation(); setFile(null); setMessage(''); setJobId('') }}><X size={14} /></button>
          </>
        ) : (
          <>
            <span className="image-dropzone-icon"><ImagePlus size={19} /></span>
            <strong>Drop an image or browse</strong>
            <small>PNG, JPG, or WebP · Up to 10 MB</small>
            <span className="image-browse-label"><Upload size={12} /> Choose image</span>
          </>
        )}
      </div>

      <div className="preset-control" aria-label="Choose a model preset">
        <button type="button" aria-pressed={preset === 'game_asset'} className={preset === 'game_asset' ? 'preset-active' : ''} onClick={() => setPreset('game_asset')}>
          <strong>Game asset</strong><small>Detailed model</small>
        </button>
        <button type="button" aria-pressed={preset === '3d_print'} className={preset === '3d_print' ? 'preset-active' : ''} onClick={() => setPreset('3d_print')}>
          <strong>3D print</strong><small>Print-ready shape</small>
        </button>
      </div>

      <div className="background-tip"><Sparkles size={13} /><span>For cleaner results, use a single subject on a plain, contrasting background. Remove shadows and crop close to the object.</span></div>
      <button className="submit-job-button" type="button" disabled={!file || submitting} onClick={submit}>
        {submitting ? <LoaderCircle className="submit-spinner" size={14} /> : <Sparkles size={14} />}
        {submitting ? 'Uploading and creating job…' : 'Create 3D job'}
      </button>
      {message && <p className={`upload-message ${jobId ? 'upload-message-success' : ''}`} role="status">{message}{jobId && <span> Job ID: {jobId}</span>}</p>}
    </div>
  )
}
