import { ExternalLinkIcon, MoreIcon } from './icons'
import { ItemPreview, SiteIcon } from './ItemPreview'
import { isWebUrl } from './ItemRow'
import { Menu, type MenuEntry } from './Menu'
import type { Preview } from './preview'
import type { SearchResult } from './search'

interface ItemCardProps {
  item: SearchResult
  preview: Preview
  titleLevel: 'h3' | 'h4'
  /** Day-grouped lists leave the date out; search results and topic pages show it. */
  showDate?: boolean
  /** No More menu when this is missing (the topic page, BAC-61 Decision 3). */
  onDelete?: (item: SearchResult) => void
  deleteDisabled?: boolean
  /** Called after Copy link with whether the clipboard took the URL. */
  onCopied?: (copied: boolean) => void
}

/** BAC-93 R-10: a card with the preview, site, title, optional snippet, Open and the More menu. */
export function ItemCard({ item, preview, titleLevel: Title, showDate = false, onDelete, deleteDisabled, onCopied }: ItemCardProps) {
  const webUrl = isWebUrl(item.sourceUrl)
  const site = preview.host || item.platform.toLowerCase()
  const entries: MenuEntry[] = []
  if (webUrl) {
    entries.push({ kind: 'link', label: 'Open in new tab', href: item.sourceUrl })
    entries.push({ kind: 'button', label: 'Copy link', onSelect: () => void copyLink(item.sourceUrl).then((copied) => onCopied?.(copied)) })
  }
  if (onDelete) {
    if (entries.length > 0) entries.push({ kind: 'separator' })
    entries.push({ kind: 'button', label: 'Delete', ariaLabel: `Delete ${item.title}`, danger: true, disabled: deleteDisabled, onSelect: () => onDelete(item) })
  }

  return (
    <li className="card">
      <ItemPreview preview={preview} size="card" />
      <div className="card-body">
        <p className="card-meta">
          <SiteIcon preview={preview} />
          <span className="card-site">{site}</span>
          {showDate && <span>· {formatDate(item.capturedAt)}</span>}
        </p>
        <Title className="card-title" title={item.title}>{item.title}</Title>
        {item.matchedChunk && <p className="snippet card-snippet">{item.matchedChunk.snippet}</p>}
        <div className="card-footer">
          {webUrl && (
            <a className="icon-link" href={item.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label="Open source">
              <ExternalLinkIcon size={18} />
            </a>
          )}
          {onDelete && (
            <Menu label={`More actions for ${item.title}`} trigger={<MoreIcon />} triggerClassName="icon-button ghost" entries={entries} />
          )}
        </div>
      </div>
    </li>
  )
}

/** Copy only the URL. A refused clipboard (no permission, not a secure context) is a `false`. */
export async function copyLink(url: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false
    await navigator.clipboard.writeText(url)
    return true
  } catch {
    return false
  }
}

function formatDate(capturedAt: string): string {
  const date = new Date(capturedAt)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString()
}
