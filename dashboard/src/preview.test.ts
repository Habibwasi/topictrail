import { expect, test } from 'vitest'
import { cleanTitle, CODE_TINT, DEEP_TINTS, MONOGRAM_COLORS, PALE_TINTS, previewFor, type PreviewKind } from './preview'

const item = (sourceUrl: string, extra: { id?: string; platform?: string; title?: string } = {}) => ({
  id: extra.id ?? 'id-1',
  title: extra.title ?? 'A title',
  platform: extra.platform ?? 'WEB',
  sourceUrl,
  capturedAt: '2026-12-15T10:00:00Z',
})

test.each<[string, string, PreviewKind]>([
  ['youtube.com', 'https://www.youtube.com/watch?v=1', 'video'],
  ['youtu.be', 'https://youtu.be/abc', 'video'],
  ['github.com', 'https://github.com/vitejs/vite', 'code'],
  ['a vercel.app subdomain', 'https://my-app.vercel.app/', 'code'],
  ['developer.mozilla.org', 'https://developer.mozilla.org/en-US/', 'doc'],
  ['a docs.* host', 'https://docs.python.org/3/', 'doc'],
  ['a /docs/ path', 'https://example.org/docs/intro', 'doc'],
  ['a /wiki/ path', 'https://example.org/wiki/Main_Page', 'doc'],
  ['power.dk', 'https://www.power.dk/kategori/x', 'shop'],
  ['amazon under another suffix', 'https://smile.amazon.co.uk/item', 'shop'],
  ['a /product path', 'https://store.example/product/42', 'shop'],
  ['linkedin.com', 'https://www.linkedin.com/feed/', 'social'],
  ['reddit.com', 'https://old.reddit.com/r/x', 'social'],
  ['anything else', 'https://example.org/page', 'generic'],
])('BAC-93 R-7: %s is %s', (_name, url, kind) => {
  expect(previewFor(item(url)).kind).toBe(kind)
})

test('R-7: platform YOUTUBE is video whatever the host; matching ignores case', () => {
  expect(previewFor(item('https://example.org/', { platform: 'YOUTUBE' })).kind).toBe('video')
  expect(previewFor(item('https://GitHub.COM/x')).kind).toBe('code')
  expect(previewFor(item('https://example.org/DOCS/x')).kind).toBe('doc')
})

test('R-7: the first matching kind wins', () => {
  expect(previewFor(item('https://www.youtube.com/docs/x')).kind).toBe('video')
  expect(previewFor(item('https://github.com/x/docs/y')).kind).toBe('code')
})

test('R-7: a host must match whole labels', () => {
  expect(previewFor(item('https://box.com/')).kind).toBe('generic')
  expect(previewFor(item('https://notgithub.com/')).kind).toBe('generic')
})

test('R-7: host drops www.; the monogram is the first letter of the registrable name', () => {
  expect(previewFor(item('https://www.github.com/x'))).toMatchObject({ host: 'github.com', monogram: 'G' })
  expect(previewFor(item('https://developer.mozilla.org/'))).toMatchObject({ host: 'developer.mozilla.org', monogram: 'M' })
  expect(previewFor(item('https://www.bbc.co.uk/news'))).toMatchObject({ host: 'bbc.co.uk', monogram: 'B' })
  expect(previewFor(item('https://youtu.be/abc')).monogram).toBe('Y')
})

test('R-7: an unparsable URL gives an empty host, "?" and a kind from the platform', () => {
  expect(previewFor(item('not a url'))).toMatchObject({ kind: 'generic', host: '', monogram: '?' })
  expect(previewFor(item('not a url', { platform: 'YOUTUBE' })).kind).toBe('video')
})

test('R-7: the same item always gives the same preview; videos vary by id, the rest by host', () => {
  const page = item('https://example.org/a')
  expect(previewFor(page)).toEqual(previewFor({ ...page }))
  const tints = new Set(Array.from({ length: 12 }, (_, index) => previewFor(item('https://www.youtube.com/watch', { id: `video-${index}`, platform: 'YOUTUBE' })).tint))
  expect(tints.size).toBeGreaterThan(1)
  for (const tint of tints) expect(DEEP_TINTS).toContain(tint)
  expect(previewFor(item('https://example.org/a', { id: 'x' })).tint).toBe(previewFor(item('https://example.org/b', { id: 'y' })).tint)
  expect(previewFor(item('https://github.com/x')).tint).toBe(CODE_TINT)
  expect(PALE_TINTS).toContain(previewFor(item('https://example.org/')).tint)
})

test('R-7: the overlay is the cleaned title', () => {
  expect(previewFor(item('https://example.org/', { title: '(3) Inbox | Mail' })).overlay).toBe('Inbox')
})

// WCAG 2 relative luminance and contrast ratio.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test('R-9: every text colour on its tint passes 4.5:1', () => {
  for (const tint of PALE_TINTS) expect(contrast('#14201B', tint)).toBeGreaterThanOrEqual(4.5)
  for (const tint of DEEP_TINTS) expect(contrast('#FFFFFF', tint)).toBeGreaterThanOrEqual(4.5)
  for (const color of MONOGRAM_COLORS) expect(contrast('#FFFFFF', color)).toBeGreaterThanOrEqual(4.5)
  expect(contrast('#E6EDF3', CODE_TINT)).toBeGreaterThanOrEqual(4.5)
})

test.each([
  ['(9) Inbox', 'Inbox'],
  ['(12+) Feed', 'Feed'],
  ['What is a URL? - Learn web development | MDN', 'What is a URL? - Learn web development'],
  ['Intro · Example', 'Intro'],
  ['Keep this | a very long trailing part that is not a site name', 'Keep this | a very long trailing part that is not a site name'.slice(0, 59).trimEnd() + '…'],
  ['No separator here', 'No separator here'],
])('R-8: cleanTitle(%j) is %j', (title, expected) => {
  expect(cleanTitle(title)).toBe(expected)
})

test('R-8: a long title is cut at 60 characters with an ellipsis', () => {
  const long = 'a'.repeat(70)
  const cleaned = cleanTitle(long)
  expect(Array.from(cleaned)).toHaveLength(60)
  expect(cleaned.endsWith('…')).toBe(true)
})

test('R-8: if nothing would be left, the original title is returned', () => {
  expect(cleanTitle(' | MDN')).toBe(' | MDN')
  expect(cleanTitle('(4) ')).toBe('(4) ')
})
