/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type KeyboardEventHandler, type ReactNode } from 'react'
import { ArrowRightFromLine, Bot, CircleCheck, Database, GitBranch, ListFilter, ShieldCheck, X, Zap, type LucideIcon } from 'lucide-react'
import type { NodeKind } from '../domain/contracts'

export const nodeKinds: Record<NodeKind, { label: string; icon: LucideIcon }> = {
  trigger: { label: 'Trigger', icon: Zap },
  read: { label: 'Read data', icon: Database },
  agent: { label: 'Agent', icon: Bot },
  rule: { label: 'Rule', icon: ListFilter },
  decision: { label: 'Decision', icon: GitBranch },
  approval: { label: 'Approval', icon: ShieldCheck },
  action: { label: 'Action', icon: ArrowRightFromLine },
  end: { label: 'Outcome', icon: CircleCheck },
}

export function KindIcon({ kind, size = 16 }: { kind: NodeKind; size?: number }) {
  const Icon = nodeKinds[kind].icon
  return <Icon size={size} aria-hidden="true" />
}

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props}>{children}</button>
}

export function Badge({ children, tone = 'neutral', dot = false }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'link'; dot?: boolean }) {
  return <span className={`badge badge-${tone}`}>{dot && <span className="status-dot" aria-hidden="true" />}{children}</span>
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><Icon size={28} strokeWidth={1.4} aria-hidden="true" /><h3>{title}</h3><p>{children}</p>{action}</div>
}

export function Modal({ title, titleId, onClose, children, className = '', onKeyDown }: { title: string; titleId: string; onClose: () => void; children: ReactNode; className?: string; onKeyDown?: KeyboardEventHandler<HTMLDialogElement> }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={dialogRef} className={`modal ${className}`} aria-labelledby={titleId} onKeyDown={onKeyDown}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal-inner">
        <header className="panel-heading"><h2 id={titleId}>{title}</h2><IconButton label="Close dialog" onClick={onClose}><X size={18} /></IconButton></header>
        {children}
      </div>
    </dialog>
  )
}