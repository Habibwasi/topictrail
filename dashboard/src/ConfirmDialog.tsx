import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface ConfirmDialogProps {
  title: string
  body: ReactNode
  confirmLabel: string
  /** A destructive action: the confirm button is drawn in the danger colour, as Delete is in the menus. */
  danger?: boolean
  /** When set, the confirm button stays disabled until this exact text is typed (R-11). */
  requirePhrase?: string
  /** Compare the typed phrase after trimming and ignoring case (the account email, R-28). */
  phraseIgnoresCase?: boolean
  /** Shown in the dialog, which stays open (R-29). */
  error?: string
  busy?: boolean
  /** Announced while `busy` (e.g. "Deleting your account…"). */
  busyText?: string
  onConfirm: () => void
  onCancel: () => void
}

const canonical = (text: string, ignoreCase: boolean) => (ignoreCase ? text.trim().toLowerCase() : text)

/**
 * In-page confirmation (BAC-59 R-3): Cancel is focused on open, Escape cancels. The dialog is
 * rendered at the end of `<body>` and everything else is made `inert`, so nothing behind it can
 * be reached while it is open; focus returns to the control that opened it.
 */
export function ConfirmDialog({ title, body, confirmLabel, danger = false, requirePhrase, phraseIgnoresCase = false, error, busy = false, busyText, onConfirm, onCancel }: ConfirmDialogProps) {
  const headingId = useId()
  const bodyId = useId()
  const phraseId = useId()
  const backdropRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [typed, setTyped] = useState('')

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const madeInert = Array.from(document.body.children).filter((element) => element !== backdropRef.current && !element.hasAttribute('inert'))
    for (const element of madeInert) element.setAttribute('inert', '')
    cancelRef.current?.focus()
    return () => {
      for (const element of madeInert) element.removeAttribute('inert')
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [busy, onCancel])

  // An empty phrase never matches, so a missing email can't enable the button.
  const phraseOk = requirePhrase === undefined
    || (requirePhrase !== '' && canonical(typed, phraseIgnoresCase) === canonical(requirePhrase, phraseIgnoresCase))

  return createPortal(
    <div ref={backdropRef} className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={headingId} aria-describedby={bodyId}>
        <h2 id={headingId}>{title}</h2>
        <div id={bodyId}>{body}</div>
        {requirePhrase !== undefined && (
          <p>
            <label htmlFor={phraseId}>Type {requirePhrase} to confirm</label>{' '}
            <input id={phraseId} value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
          </p>
        )}
        {busy && busyText && <p role="status">{busyText}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button ref={cancelRef} className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className={danger ? 'danger-button' : undefined} disabled={busy || !phraseOk} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
