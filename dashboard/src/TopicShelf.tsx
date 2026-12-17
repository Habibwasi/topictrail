import { useEffect, useRef } from 'react'
import { ArrowRightIcon } from './icons'
import type { SearchResult } from './search'
import { SHELF_SIZE, type Topic } from './topics'
import { TopicTile } from './TopicTile'

export type ShelfState = { status: 'loading' } | { status: 'done'; items: SearchResult[] } | { status: 'error' }

export const UPDATING = 'Updating…'
export const SHELF_ERROR = 'Couldn\'t load these items.'

// The topic's dot colour, from a hash of its id (never its name), so it stays put when renamed.
const DOT_COLORS = ['#2563EB', '#17694F', '#EA7A1E', '#9333EA', '#0E7490', '#B42318'] as const

export function dotColor(topicId: string): string {
  let hash = 0
  for (let index = 0; index < topicId.length; index += 1) hash = (Math.imul(hash, 31) + topicId.charCodeAt(index)) >>> 0
  return DOT_COLORS[hash % DOT_COLORS.length]
}

export const countText = (count: number) => (count === 1 ? '1 item' : `${count} items`)

interface TopicShelfProps {
  topic: Topic
  /** Missing until the shelf's request is queued: drawn as loading. */
  shelf: ShelfState | undefined
  /** Move keyboard focus to "Open topic" once, after coming back from this topic (R-23). */
  focusOpen?: boolean
  onFocused?: () => void
  onOpen: (topic: Topic) => void
  onRetry: (topicId: string) => void
}

/**
 * BAC-93 R-17 to R-19: one topic as a shelf: its name, count and badges, "Open topic", and its
 * first items as tiles. Each shelf loads, fails and retries on its own.
 */
export function TopicShelf({ topic, shelf, focusOpen = false, onFocused, onOpen, onRetry }: TopicShelfProps) {
  const name = topic.name ?? UPDATING
  const headingId = `shelf-${topic.id}`
  const detailsId = `topic-${topic.id}-details`
  const openButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!focusOpen) return
    openButton.current?.focus()
    onFocused?.()
  }, [focusOpen, onFocused])
  return (
    <section className="shelf" aria-labelledby={headingId}>
      <div className="shelf-header">
        {/* The dot sits inside the heading, so a long name that wraps keeps it on its first line. */}
        <h2 id={headingId} className="shelf-title"><span className="shelf-dot" style={{ background: dotColor(topic.id) }} aria-hidden="true" />{name}</h2>
        <span id={detailsId} className="topic-details">
          <span className="count-pill">{countText(topic.itemCount)}</span>
          {topic.isStale && <span className="badge">Being updated</span>}
          <span className="badge">{topic.hasSummary ? 'Summary available' : 'No summary yet'}</span>
        </span>
        <button ref={openButton} type="button" className="text-button shelf-open" aria-label={`Open topic ${name}`} aria-describedby={detailsId} onClick={() => onOpen(topic)}>
          Open topic <ArrowRightIcon size={16} />
        </button>
      </div>
      {(!shelf || shelf.status === 'loading') && <SkeletonTiles />}
      {shelf?.status === 'error' && (
        <p className="shelf-error">
          {SHELF_ERROR}{' '}
          <button type="button" className="text-button" aria-label={`Try again: ${name}`} onClick={() => onRetry(topic.id)}>Try again</button>
        </p>
      )}
      {shelf?.status === 'done' && shelf.items.length > 0 && (
        <ul className="tile-row">
          {shelf.items.slice(0, SHELF_SIZE).map((item) => <TopicTile key={item.id} item={item} />)}
        </ul>
      )}
    </section>
  )
}

function SkeletonTiles() {
  return (
    <ul className="tile-row" aria-hidden="true">
      {Array.from({ length: SHELF_SIZE }, (_, index) => (
        <li key={index} className="tile-item">
          <div className="preview preview-tile shimmer" />
          <span className="skeleton-line shimmer medium" />
        </li>
      ))}
    </ul>
  )
}
