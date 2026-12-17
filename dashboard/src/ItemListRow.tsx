import { shortDate } from './groupByDay'
import { copyLink } from './ItemCard'
import { CopyIcon, ExternalLinkIcon, TrashIcon } from './icons'
import { ItemPreview, SiteIcon } from './ItemPreview'
import { isWebUrl } from './urls'
import type { Preview } from './preview'
import type { SearchResult } from './search'

interface ItemListRowProps {
  item: SearchResult
  preview: Preview
  titleLevel: 'h3' | 'h4'
  /** In day groups the row shows the time; in search results, the date. */
  when: 'time' | 'date'
  onDelete: (item: SearchResult) => void
  deleteDisabled?: boolean
  onCopied?: (copied: boolean) => void
}

/**
 * BAC-93 R-11: a compact row with a thumbnail, the title on one line, site and time, and three
 * actions. The actions are faded until the row is hovered or holds focus, but always in the tab
 * order and always announced.
 */
export function ItemListRow({ item, preview, titleLevel: Title, when, onDelete, deleteDisabled, onCopied }: ItemListRowProps) {
  const webUrl = isWebUrl(item.sourceUrl)
  const site = preview.host || item.platform.toLowerCase()
  const stamp = formatWhen(item.capturedAt, when)
  return (
    <li className="list-row">
      <ItemPreview preview={preview} size="thumb" />
      <div className="list-text">
        <Title className="list-title" title={item.title}>{item.title}</Title>
        <p className="list-meta">
          <SiteIcon preview={preview} size={16} />
          <span className="list-site">{site}</span>
          {stamp && <span>· {stamp}</span>}
        </p>
        {item.matchedChunk && <p className="snippet list-snippet">{item.matchedChunk.snippet}</p>}
      </div>
      <div className="list-actions">
        {webUrl && (
          <>
            <a className="row-action" href={item.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label="Open source">
              <ExternalLinkIcon size={18} />
            </a>
            <button type="button" className="row-action" aria-label={`Copy link for ${item.title}`} onClick={() => void copyLink(item.sourceUrl).then((copied) => onCopied?.(copied))}>
              <CopyIcon size={18} />
            </button>
          </>
        )}
        <button type="button" className="row-action danger" aria-label={`Delete ${item.title}`} disabled={deleteDisabled} onClick={() => onDelete(item)}>
          <TrashIcon size={18} />
        </button>
      </div>
    </li>
  )
}

function formatWhen(capturedAt: string, when: 'time' | 'date'): string {
  const date = new Date(capturedAt)
  if (Number.isNaN(date.getTime())) return ''
  if (when === 'date') return shortDate(capturedAt)
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
}
