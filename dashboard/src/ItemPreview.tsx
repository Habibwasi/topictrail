import { BagIcon, PlayIcon } from './icons'
import type { Preview } from './preview'

export type PreviewSize = 'card' | 'thumb' | 'tile'

// Fixed placeholder bars for code previews: decorative only, never code text (R-9).
// Bar widths are in index.css (.code-bar:nth-child).
const CODE_MARKS = ['+', '+', '+', '−'] as const

/**
 * BAC-93 R-9: the generated preview. Hidden from assistive technology, since the card's own text
 * says everything. Text drawn here (the overlay title, the site letter) comes from `data-*`
 * attributes through CSS `content: attr()`, so the item title appears once as text on the page.
 * The per-item colours are the only inline styles: computed values set through the CSSOM (CSP allows it).
 */
export function ItemPreview({ preview, size }: { preview: Preview; size: PreviewSize }) {
  const { kind, overlay } = preview
  return (
    <div className={`preview preview-${size} preview-${kind}`} style={{ background: preview.tint }} aria-hidden="true">
      {kind === 'video' && <span className="play-badge"><PlayIcon /></span>}
      {kind === 'code' && (
        <span className="code-bars">
          {CODE_MARKS.map((mark, index) => (
            <span key={index} className="code-bar">
              <span className={mark === '+' ? 'code-mark add' : 'code-mark remove'}>{mark}</span>
              <span className="code-line" />
            </span>
          ))}
        </span>
      )}
      {kind === 'doc' && (
        <span className="doc-page">
          <span className="preview-overlay doc-title" data-overlay={overlay} />
          <span className="doc-line" />
          <span className="doc-line short" />
          <span className="doc-line" />
        </span>
      )}
      {kind === 'shop' && <span className="shop-icon"><BagIcon /></span>}
      {kind === 'social' && <span className="social-letter" style={{ background: preview.monogramBg }} data-letter={preview.monogram} />}
      {(kind === 'video' || kind === 'code' || kind === 'generic') && <span className="preview-overlay" data-overlay={overlay} />}
    </div>
  )
}

/** The small site icon: the first letter of the site's name on a colour picked from its host. */
export function SiteIcon({ preview, size = 18 }: { preview: Preview; size?: 16 | 18 }) {
  return <span className={`site-icon site-icon-${size}`} style={{ background: preview.monogramBg }} data-letter={preview.monogram} aria-hidden="true" />
}
