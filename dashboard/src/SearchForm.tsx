import { useId, useRef, type FormEvent } from 'react'
import { SearchIcon } from './icons'
import { SEARCH_MODES, type SearchMode } from './search'

const MODE_LABELS: Record<SearchMode, string> = { SEMANTIC: 'Semantic', KEYWORD: 'Keyword', HYBRID: 'Hybrid' }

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

/**
 * BAC-60 R-1, R-2: search on submit only; blank text returns to the list.
 * BAC-93 R-6: one field with an icon submit, the label kept for screen readers, and the mode as a
 * group of radios.
 */
export function SearchForm({ draft, onDraftChange, mode, onModeChange, onSearch, onClear, searching, showClear }: SearchFormProps) {
  const fieldId = useId()
  const modeName = useId()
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
    <form className="search" role="search" onSubmit={handleSubmit}>
      <div className="search-field">
        <label htmlFor={fieldId} className="visually-hidden">Search your library</label>
        <span className="search-icon"><SearchIcon /></span>
        <input
          id={fieldId}
          ref={fieldRef}
          type="search"
          maxLength={500}
          autoComplete="off"
          placeholder="Search your library"
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
        />
        <button type="submit" className="icon-button search-submit" aria-label="Search" disabled={searching}>
          <SearchIcon />
        </button>
      </div>
      <fieldset className="segmented">
        <legend className="visually-hidden">Search mode</legend>
        {SEARCH_MODES.map((option) => (
          <label key={option} className="segment">
            <input
              type="radio"
              name={modeName}
              value={option}
              checked={mode === option}
              onChange={() => onModeChange(option)}
            />
            <span>{MODE_LABELS[option]}</span>
          </label>
        ))}
      </fieldset>
      {showClear && <button type="button" className="text-button" onClick={handleClear}>Clear</button>}
    </form>
  )
}
