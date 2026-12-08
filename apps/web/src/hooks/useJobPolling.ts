'use client'

import { useEffect, useState } from 'react'

const POLL_INTERVAL_MS = 2_500
const MAX_BACKOFF_MS = 30_000

export type JobUiStatus = 'QUEUED' | 'GENERATING' | 'PROCESSING' | 'READY' | 'FAILED'

export type PolledJob = {
  id: string
  status: JobUiStatus
  assets: Record<string, string>
  metadata: Record<string, unknown> | null
  errorMessage: string | null
  createdAt?: string
  updatedAt?: string
  completedAt?: string | null
}

type JobApiResponse = {
  id: string
  status: string
  assets?: Record<string, string>
  metadata?: Record<string, unknown> | null
  outputUrl?: string | null
  errorMessage?: string | null
  createdAt?: string
  updatedAt?: string
  completedAt?: string | null
}

type JobPollingState = {
  job: PolledJob | null
  error: string | null
  networkError: string | null
  isPolling: boolean
  retryInMs: number | null
}

function normalizeJob(response: JobApiResponse): PolledJob {
  const statusMap: Record<string, JobUiStatus> = {
    queued: 'QUEUED',
    generating: 'GENERATING',
    converting: 'PROCESSING',
    processing: 'PROCESSING',
    completed: 'READY',
    ready: 'READY',
    failed: 'FAILED',
  }
  const status = statusMap[response.status]
  if (!status) throw new Error('The server returned an unknown job status.')

  return {
    id: response.id,
    status,
    assets: {
      ...(response.assets ?? {}),
      ...(!response.assets?.glbUrl && response.outputUrl ? { glbUrl: response.outputUrl } : {}),
    },
    metadata: response.metadata ?? null,
    errorMessage: response.errorMessage ?? null,
    createdAt: response.createdAt,
    updatedAt: response.updatedAt,
    completedAt: response.completedAt,
  }
}

function isRetryableStatus(status: number) {
  return status === 429 || status >= 500
}

/** Poll a job immediately, then every 2.5 seconds; network failures use capped exponential backoff. */
export function useJobPolling(jobId: string | null) {
  const [pollGeneration, setPollGeneration] = useState(0)
  const [state, setState] = useState<JobPollingState>({
    job: null,
    error: null,
    networkError: null,
    isPolling: false,
    retryInMs: null,
  })

  useEffect(() => {
    if (!jobId) {
      setState({ job: null, error: null, networkError: null, isPolling: false, retryInMs: null })
      return
    }

    let stopped = false
    let retries = 0
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    setState({
      job: { id: jobId, status: 'QUEUED', assets: {}, metadata: null, errorMessage: null },
      error: null,
      networkError: null,
      isPolling: true,
      retryInMs: null,
    })

    const schedule = (delayMs: number) => {
      if (stopped) return
      setState((current) => ({ ...current, isPolling: true, retryInMs: delayMs }))
      timeoutId = setTimeout(poll, delayMs)
    }

    const poll = async () => {
      if (stopped) return
      controller = new AbortController()
      try {
        const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        })

        if (!response.ok) {
          const body = await response.json().catch(() => null) as { error?: string } | null
          if (isRetryableStatus(response.status)) {
            throw new Error(body?.error || `Job status request failed with HTTP ${response.status}.`)
          }
          setState((current) => ({
            ...current,
            error: body?.error || `Job status request failed with HTTP ${response.status}.`,
            networkError: null,
            isPolling: false,
            retryInMs: null,
          }))
          return
        }

        const responseBody = await response.json() as JobApiResponse
        const job = normalizeJob(responseBody)
        retries = 0
        setState({ job, error: null, networkError: null, isPolling: false, retryInMs: null })
        if (job.status === 'READY' || job.status === 'FAILED') return
        schedule(POLL_INTERVAL_MS)
      } catch (error) {
        if (stopped || (error instanceof DOMException && error.name === 'AbortError')) return
        retries += 1
        const delayMs = Math.min(POLL_INTERVAL_MS * (2 ** (retries - 1)), MAX_BACKOFF_MS)
        const reason = error instanceof Error ? error.message : 'Network request failed.'
        setState((current) => ({
          ...current,
          error: null,
          networkError: `${reason} Retrying shortly.`,
          isPolling: true,
          retryInMs: delayMs,
        }))
        timeoutId = setTimeout(poll, delayMs)
      }
    }

    void poll()
    return () => {
      stopped = true
      if (timeoutId) clearTimeout(timeoutId)
      controller?.abort()
    }
  }, [jobId, pollGeneration])

  return { ...state, restartPolling: () => setPollGeneration((generation) => generation + 1) }
}
