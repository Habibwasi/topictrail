import { ItemPreview } from './ItemPreview'
import { previewFor } from './preview'
import type { SearchResult } from './search'
import { isWebUrl } from './urls'

/**
 * BAC-93 R-19: one item on a topic shelf. The whole tile is one link to the source (through
 * `isWebUrl`), named by the title; a plain block when the URL isn't a web URL. No delete here
 * (BAC-61 Decision 3).
 */
export function TopicTile({ item }: { item: SearchResult }) {
  const preview = previewFor(item)
  const date = new Date(item.capturedAt)
  const meta = [preview.host || item.platform.toLowerCase(), Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString()].filter(Boolean).join(' · ')
  const content = (
    <>
      <ItemPreview preview={preview} size="tile" />
      <span className="tile-title">{item.title}</span>
      <span className="tile-meta" aria-hidden="true">{meta}</span>
    </>
  )
  return (
    <li className="tile-item">
      {isWebUrl(item.sourceUrl)
        ? <a className="tile" href={item.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={item.title} title={item.title}>{content}</a>
        : <div className="tile">{content}</div>}
    </li>
  )
}
