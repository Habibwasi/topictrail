import type { PreviewKind } from './preview'

export type KindFilter = 'all' | PreviewKind

const CHIPS: { value: PreviewKind; label: string }[] = [
  { value: 'video', label: 'Videos' },
  { value: 'doc', label: 'Articles' },
  { value: 'code', label: 'Code' },
  { value: 'shop', label: 'Shopping' },
  { value: 'social', label: 'Social' },
  { value: 'generic', label: 'Other' },
]

interface FilterChipsProps {
  /** How many loaded items have each kind. */
  counts: Partial<Record<PreviewKind, number>>
  total: number
  value: KindFilter
  onChange: (value: KindFilter) => void
}

/**
 * BAC-93 R-15: filter the loaded items by kind. Only All shows a count. A chip that would match
 * nothing is hidden, unless it is the one chosen (after its last item was deleted), so the choice
 * stays visible.
 */
export function FilterChips({ counts, total, value, onChange }: FilterChipsProps) {
  return (
    <div className="chips" role="group" aria-label="Filter by kind">
      <button type="button" className="chip" aria-pressed={value === 'all'} onClick={() => onChange('all')}>
        All <span className="chip-count">{total}</span>
      </button>
      {CHIPS.filter((chip) => (counts[chip.value] ?? 0) > 0 || chip.value === value).map((chip) => (
        <button key={chip.value} type="button" className="chip" aria-pressed={value === chip.value} onClick={() => onChange(chip.value)}>
          {chip.label}
        </button>
      ))}
    </div>
  )
}
