import { useId, useRef, type FormEvent } from 'react'
import { SEARCH_MODES, type SearchMode } from './search'

const MODE_LABELS: Record<SearchMode, string> = { HYBRID: 'Hybrid', KEYWORD: 'Keyword', SEMANTIC: 'Semantic' }

interface SearchFormProps {
  /** The draft lives in `App`, so an account change clears it (R-8). */
  draft: string
  onDraftChange: (text: string) => void
  /** Used by the next search; changing it doesn't search (BAC-65 Decision 2). */
  mode: SearchMode
  onModeChange: (mode: SearchMode) => void
  onSearch: (text: string) => void
  onClear: () => void
  searching: boolean
  showClear: boolean
}

/** BAC-60 R-1, R-2: search on submit only; blank text returns to the list. */
export function SearchForm({ draft, onDraftChange, mode, onModeChange, onSearch, onClear, searching, showClear }: SearchFormProps) {
  const fieldId = useId()
  const modeId = useId()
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
      <label htmlFor={modeId} className="mode-label">Mode</label>
      <select id={modeId} value={mode} onChange={(event) => onModeChange(event.target.value as SearchMode)}>
        {SEARCH_MODES.map((option) => <option key={option} value={option}>{MODE_LABELS[option]}</option>)}
      </select>
      <button type="submit" disabled={searching}>Search</button>
      {showClear && <button type="button" className="secondary" onClick={handleClear}>Clear</button>}
    </form>
  )
}
