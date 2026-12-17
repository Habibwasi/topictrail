// BAC-93 R-13: group items by the local calendar day they were captured, newest day first.

export interface DayGroup<T> {
  /** `YYYY-MM-DD` in local time, or "earlier" for items with an unreadable date. */
  key: string
  label: string
  items: T[]
}

const EARLIER = 'earlier'

function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** Today, Yesterday, else e.g. "Saturday, Nov 29" in the browser's language. */
function labelFor(date: Date, now: Date): string {
  const today = dayKey(now)
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const key = dayKey(date)
  if (key === today) return 'Today'
  if (key === yesterday) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(date)
}

/** Items keep their order inside a day; days run newest first; unreadable dates go last as "Earlier". */
export function groupByDay<T extends { capturedAt: string }>(items: readonly T[], now: Date = new Date()): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>()
  for (const item of items) {
    const date = new Date(item.capturedAt)
    const valid = !Number.isNaN(date.getTime())
    const key = valid ? dayKey(date) : EARLIER
    let group = groups.get(key)
    if (!group) {
      group = { key, label: valid ? labelFor(date, now) : 'Earlier', items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === EARLIER) return 1
    if (b.key === EARLIER) return -1
    return a.key < b.key ? 1 : a.key > b.key ? -1 : 0
  })
}

/**
 * BAC-93 R-24: the date on cards, rows and tiles where there is no day heading: "Nov 29" in the
 * browser's language, with the year only when it isn't this year. "" for an unreadable date.
 */
export function shortDate(capturedAt: string, now: Date = new Date()): string {
  const date = new Date(capturedAt)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year }).format(date)
}
