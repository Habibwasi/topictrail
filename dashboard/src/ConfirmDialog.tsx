import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

interface ConfirmDialogProps {
  title: string
  body: ReactNode
  confirmLabel: string
  /** When set, the confirm button stays disabled until this exact text is typed (R-11). */
  requirePhrase?: string
  /** Compare the typed phrase after trimming and ignoring case (the account email, R-28). */
  phraseIgnoresCase?: boolean
  /** Shown in the dialog, which stays open (R-29). */
  error?: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

const canonical = (text: string, ignoreCase: boolean) => (ignoreCase ? text.trim().toLowerCase() : text)

/** In-page confirmation (BAC-59 R-3): Cancel is focused on open, Escape cancels. */
export function ConfirmDialog({ title, body, confirmLabel, requirePhrase, phraseIgnoresCase = false, error, busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const headingId = useId()
  const phraseId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [typed, setTyped] = useState('')

  useEffect(() => { cancelRef.current?.focus() }, [])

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

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={headingId}>
        <h2 id={headingId}>{title}</h2>
        {body}
        {requirePhrase !== undefined && (
          <p>
            <label htmlFor={phraseId}>Type {requirePhrase} to confirm</label>{' '}
            <input id={phraseId} value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button ref={cancelRef} className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button disabled={busy || !phraseOk} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
