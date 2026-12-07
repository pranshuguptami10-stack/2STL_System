'use client'

import { AlertCircle, Check, LoaderCircle } from 'lucide-react'
import type { PolledJob } from '../hooks/useJobPolling'

const steps = [
  { status: 'QUEUED', label: 'Queued' },
  { status: 'GENERATING', label: 'Generating 3D Geometry' },
  { status: 'PROCESSING', label: 'Repairing & Exporting Formats' },
  { status: 'READY', label: 'Ready' },
] as const

type JobProgressStepperProps = {
  job: PolledJob
  isPolling: boolean
  networkError: string | null
  error: string | null
}

export default function JobProgressStepper({ job, isPolling, networkError, error }: JobProgressStepperProps) {
  const activeIndex = job.status === 'FAILED' ? -1 : steps.findIndex((step) => step.status === job.status)

  return (
    <section className="job-progress-panel" aria-label="3D generation progress" aria-live="polite">
      <div className="job-progress-heading">
        <span className="job-progress-eyebrow">JOB PROGRESS</span>
        <span className="job-progress-state">
          {job.status === 'FAILED' ? 'Needs attention' : networkError ? 'Reconnecting' : isPolling ? 'Updating' : job.status === 'READY' ? 'Complete' : 'In progress'}
        </span>
      </div>
      <ol className="job-stepper">
        {steps.map((step, index) => {
          const complete = job.status === 'READY' || index < activeIndex
          const active = index === activeIndex && job.status !== 'READY'
          return (
            <li key={step.status} className={`job-step ${complete ? 'job-step-complete' : ''} ${active ? 'job-step-active' : ''}`}>
              <span className="job-step-marker" aria-hidden="true">
                {complete ? <Check size={12} /> : active ? <LoaderCircle className="job-step-spinner" size={13} /> : job.status === 'FAILED' && index === 0 ? <AlertCircle size={12} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
              </span>
              <span className="job-step-label">{step.label}</span>
            </li>
          )
        })}
      </ol>
      {(networkError || error || job.errorMessage) && (
        <p className={job.status === 'FAILED' || error ? 'job-progress-error' : 'job-progress-note'} role="status">
          {job.errorMessage || error || networkError}
        </p>
      )}
      <span className="job-progress-id">Job {job.id}</span>
    </section>
  )
}
