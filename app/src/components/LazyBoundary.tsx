import { Component, Suspense, type ReactNode } from 'react'
import { CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react'
import { Modal } from '../ui/Controls'
import { LazyGenerationContext } from '../ui/retryable-lazy'

let nextBoundaryId = 1

interface LazyBoundaryProps {
  label: string
  modalTitle?: string
  modalClassName?: string
  onClose?: () => void
  children?: ReactNode
}

interface LazyBoundaryState {
  failed: boolean
  attempt: number
}

/**
 * Wraps lazy-loaded views and modals in both a Suspense loading announcement and an ErrorBoundary
 * with retry recovery, so a failed chunk request never unmounts the workbench or drops session state.
 */
export class LazyBoundary extends Component<LazyBoundaryProps, LazyBoundaryState> {
  private readonly instanceId = nextBoundaryId++
  state: LazyBoundaryState = { failed: false, attempt: 0 }

  static getDerivedStateFromError(): Partial<LazyBoundaryState> {
    return { failed: true }
  }

  private readonly retry = () => {
    this.setState(current => ({ failed: false, attempt: current.attempt + 1 }))
  }

  render() {
    const { label, modalTitle, modalClassName, onClose, children } = this.props
    if (this.state.failed) {
      const alert = (
        <div className="inline-alert" role="alert">
          <CircleAlert size={16} />
          <span>Could not load {label}. Your workspace state is preserved.</span>
          <button type="button" className="text-button" onClick={this.retry}>
            <RefreshCw size={14} />Retry
          </button>
        </div>
      )
      if (modalTitle && onClose) {
        return (
          <Modal title={modalTitle} titleId="lazy-error-title" className={modalClassName} onClose={onClose}>
            <div className="modal-body">{alert}</div>
          </Modal>
        )
      }
      return alert
    }

    const fallback = modalTitle && onClose ? (
      <Modal title={modalTitle} titleId="lazy-loading-title" className={modalClassName} onClose={onClose}>
        <div className="modal-body" role="status" aria-live="polite">
          <LoaderCircle size={16} className="spin" />Loading {label}
        </div>
      </Modal>
    ) : (
      <p className="context-loading" role="status" aria-live="polite">
        <LoaderCircle size={16} className="spin" />Loading {label}
      </p>
    )

    const generation = `${this.instanceId}:${this.state.attempt}`
    return (
      <LazyGenerationContext.Provider value={generation}>
        <Suspense key={generation} fallback={fallback}>
          {children}
        </Suspense>
      </LazyGenerationContext.Provider>
    )
  }
}
