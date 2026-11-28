// One item row, shared by the library, search results and the topic page (BAC-61 R-6, R-14).
import type { SearchResult } from './search'

/** True only for http and https URLs; every link built from API data goes through this. */
export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

interface ItemRowProps {
  item: SearchResult
  titleLevel: 'h2' | 'h3' | 'h4'
  /** No Delete button when this is missing (the topic page, Decision 3). */
  onDelete?: (item: SearchResult) => void
  deleteDisabled?: boolean
}

export function ItemRow({ item, titleLevel: Title, onDelete, deleteDisabled }: ItemRowProps) {
  return (
    <li>
      <Title>{item.title}</Title>
      {item.matchedChunk && <p className="snippet">{item.matchedChunk.snippet}</p>}
      <p>{item.platform} · {new Date(item.capturedAt).toLocaleDateString()}</p>
      <div className="row">
        {isWebUrl(item.sourceUrl) && <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Open source</a>}
        {onDelete && (
          <button className="secondary" aria-label={`Delete ${item.title}`} disabled={deleteDisabled} onClick={() => onDelete(item)}>Delete</button>
        )}
      </div>
    </li>
  )
}
