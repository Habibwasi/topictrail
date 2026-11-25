import { useId, useRef, type FormEvent } from 'react'

interface SearchFormProps {
  /** The draft lives in `App`, so an account change clears it (R-8). */
  draft: string
  onDraftChange: (text: string) => void
  onSearch: (text: string) => void
  onClear: () => void
  searching: boolean
  showClear: boolean
}

/** BAC-60 R-1, R-2: search on submit only; blank text returns to the list. */
export function SearchForm({ draft, onDraftChange, onSearch, onClear, searching, showClear }: SearchFormProps) {
  const fieldId = useId()
  const fieldRef = useRef<HTMLInputElement>(null)

  // The Clear button disappears when clicked; keep focus in the form instead of losing it to the page.
  function handleClear() {
    onClear()
    fieldRef.current?.focus()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (text) onSearch(text)
    else onClear()
  }

  return (
    <form className="search row" role="search" onSubmit={handleSubmit}>
      <label htmlFor={fieldId}>Search your library</label>
      <input
        id={fieldId}
        ref={fieldRef}
        type="search"
        maxLength={500}
        autoComplete="off"
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
      />
      <button type="submit" disabled={searching}>Search</button>
      {showClear && <button type="button" className="secondary" onClick={handleClear}>Clear</button>}
    </form>
  )
}
