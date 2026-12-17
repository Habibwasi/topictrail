// BAC-93 R-7, R-8: the generated preview for a captured item. Pure functions, no network: the CSP
// allows no outside images, so the look comes from the item's host, platform and title only.
import type { CapturedItem } from './items'

export type PreviewKind = 'video' | 'code' | 'doc' | 'shop' | 'social' | 'generic'

export interface Preview {
  kind: PreviewKind
  /** The URL's host without `www.`; empty when the URL can't be parsed. */
  host: string
  /** First letter of the registrable name, upper-case; "?" when there is none. */
  monogram: string
  monogramBg: string
  /** The preview background. */
  tint: string
  /** A short title for the preview (`cleanTitle`). */
  overlay: string
}

/**
 * Host rules per kind, checked in this order (first match wins). An entry matches the host itself
 * and its subdomains; `*.x` matches subdomains of x only; `x.*` matches x under any suffix
 * (`amazon.*` → amazon.de, smile.amazon.co.uk; `docs.*` → docs.python.org).
 */
export const PREVIEW_HOSTS: Record<Exclude<PreviewKind, 'generic'>, { hosts: readonly string[]; paths?: readonly string[] }> = {
  video: { hosts: ['youtube.com', 'youtu.be', 'vimeo.com'] },
  code: { hosts: ['github.com', 'gitlab.com', 'bitbucket.org', 'linear.app', '*.vercel.app', 'vercel.com', 'stackoverflow.com'] },
  doc: {
    hosts: ['developer.mozilla.org', 'theodinproject.com', 'docs.*', '*.readthedocs.io', 'wikipedia.org', 'medium.com', 'dev.to', 'overleaf.com'],
    paths: ['/docs/', '/learn/', '/wiki/'],
  },
  shop: {
    hosts: ['power.dk', 'hm.com', 'zara.com', 'jackjones.com', 'amazon.*', 'ebay.*', 'elgiganten.dk'],
    paths: ['/product', '/p/', '/shop'],
  },
  social: { hosts: ['linkedin.com', 'discord.com', 'web.whatsapp.com', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'reddit.com'] },
}

const KIND_ORDER = ['video', 'code', 'doc', 'shop', 'social'] as const

/** Pale tints carry ink text (`--ink`, ≥ 4.5:1); deep tints and the code background carry white. */
export const PALE_TINTS = ['#DCE7F7', '#E7E3F5', '#F3E9DD', '#E3F0EA', '#F6E3E3', '#E6EEF0'] as const
export const DEEP_TINTS = ['#2B1F4A', '#123B5E', '#3A1414', '#1D3B66'] as const
export const CODE_TINT = '#0D1117'
/** Site-icon backgrounds; each carries a white letter at ≥ 4.5:1. */
export const MONOGRAM_COLORS = ['#24292F', '#C2410C', '#1D4ED8', '#6D28D9', '#0E7490', '#17694F', '#9F1239', '#B42318'] as const

// Second-level labels that sit under a country code, so the name is one label further left.
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu'])

export function previewFor(item: CapturedItem): Preview {
  const overlay = cleanTitle(item.title)
  let url: URL | null = null
  try {
    url = new URL(item.sourceUrl)
  } catch {
    url = null
  }
  const host = url ? url.hostname.toLowerCase().replace(/^www\./, '') : ''
  const path = url ? url.pathname.toLowerCase() : ''
  const kind = kindFor(item.platform, host, path)
  const tint = kind === 'code'
    ? CODE_TINT
    : kind === 'video' ? pick(DEEP_TINTS, item.id) : pick(PALE_TINTS, host)
  return { kind, host, monogram: monogramFor(host), monogramBg: pick(MONOGRAM_COLORS, host), tint, overlay }
}

function kindFor(platform: string, host: string, path: string): PreviewKind {
  if (platform === 'YOUTUBE') return 'video'
  if (!host) return 'generic'
  for (const kind of KIND_ORDER) {
    const rule = PREVIEW_HOSTS[kind]
    if (rule.hosts.some((entry) => hostMatches(host, entry))) return kind
    if (rule.paths?.some((part) => path.includes(part))) return kind
  }
  return 'generic'
}

function hostMatches(host: string, entry: string): boolean {
  if (entry.startsWith('*.')) return host.endsWith(entry.slice(1))
  if (entry.endsWith('.*')) {
    const name = entry.slice(0, -2)
    return host.startsWith(`${name}.`) || host.includes(`.${name}.`)
  }
  return host === entry || host.endsWith(`.${entry}`)
}

function monogramFor(host: string): string {
  const labels = host.split('.').filter(Boolean)
  if (labels.length === 0) return '?'
  let index = labels.length >= 2 ? labels.length - 2 : 0
  if (labels.length >= 3 && labels[labels.length - 1].length === 2 && SECOND_LEVEL.has(labels[index])) index -= 1
  const letter = labels[index].match(/[a-z0-9]/i)?.[0]
  return letter ? letter.toUpperCase() : '?'
}

/** FNV-1a: a small, stable string hash, so the same item always gets the same colours. */
function hash(text: string): number {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 0x01000193)
  }
  return value >>> 0
}

function pick<T>(list: readonly T[], key: string): T {
  return list[hash(key) % list.length]
}

const MAX_OVERLAY = 60
const SEPARATORS = [' | ', ' - ', ' · ']

/**
 * R-8: drop a leading notification counter "(9) ", then a short trailing site name after the last
 * " | ", " - " or " · ", and cut at 60 characters with "…". Never returns an empty string.
 */
export function cleanTitle(title: string): string {
  let text = title.replace(/^\(\d+\+?\)\s+/, '')
  const cut = Math.max(...SEPARATORS.map((separator) => text.lastIndexOf(separator)))
  if (cut >= 0) {
    const separator = SEPARATORS.find((candidate) => text.startsWith(candidate, cut))!
    const tail = text.slice(cut + separator.length).trim()
    if (tail.length < 30) text = text.slice(0, cut)
  }
  text = text.trim()
  if (!text) return title
  const characters = Array.from(text)
  if (characters.length > MAX_OVERLAY) text = `${characters.slice(0, MAX_OVERLAY - 1).join('').trimEnd()}…`
  return text
}
