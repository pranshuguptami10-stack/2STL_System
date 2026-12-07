import { useEffect, useRef } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import type { PipelineError } from '../shared/errors/pipelineErrors'

interface ErrorDialogProps {
  error: PipelineError
  onDismiss: () => void
}

export default function ErrorDialog({ error, onDismiss }: ErrorDialogProps) {
  const dismissButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    dismissButton.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onDismiss])

  return (
    <div className="error-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onDismiss()
    }}>
      <section
        className="error-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pipeline-error-title"
        aria-describedby="pipeline-error-message"
      >
        <button className="error-dialog-close" type="button" onClick={onDismiss} aria-label="Dismiss error">
          <X size={17} />
        </button>
        <span className="error-dialog-icon"><TriangleAlert size={20} /></span>
        <p className="error-dialog-kicker">IMAGE2PRINT NEEDS ATTENTION</p>
        <h2 id="pipeline-error-title">We couldn’t complete that step</h2>
        <p className="error-dialog-message" id="pipeline-error-message">{error.userMessage}</p>
        <div className="error-dialog-stage">
          <span>Pipeline component</span>
          <strong>{error.component}</strong>
          <code>{error.code}</code>
        </div>
        <p className="error-dialog-help">Developer diagnostics were written to the browser console.</p>
        <button ref={dismissButton} className="button button-primary error-dialog-dismiss" type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </section>
    </div>
  )
}
