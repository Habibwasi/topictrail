import { GridIcon, ListIcon } from './icons'
import type { LibraryView } from './libraryView'

/** BAC-93 R-12: two icon buttons with aria-pressed; the pressed one is the current view. */
export function ViewToggle({ value, onChange }: { value: LibraryView; onChange: (view: LibraryView) => void }) {
  return (
    <div className="view-toggle" role="group" aria-label="Layout">
      <button type="button" className="toggle-button" aria-label="Grid view" aria-pressed={value === 'grid'} onClick={() => onChange('grid')}>
        <GridIcon size={18} />
      </button>
      <button type="button" className="toggle-button" aria-label="List view" aria-pressed={value === 'list'} onClick={() => onChange('list')}>
        <ListIcon size={18} />
      </button>
    </div>
  )
}
