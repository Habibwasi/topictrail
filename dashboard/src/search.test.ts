import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from './api'
import { isSearchPage, searchItems } from './search'

afterEach(() => vi.unstubAllGlobals())

const item = { id: 'i1', title: 't', platform: 'YOUTUBE', sourceUrl: 'https://x.test', capturedAt: '2026-11-12T00:00:00Z' }

function stubFetch(response: () => Response = () => Response.json({ items: [], nextCursor: null })) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => response())
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

test('R-3: sends q, mode=SEMANTIC (the default) and limit=25 with the bearer token', async () => {
  const fetchMock = stubFetch()
  await searchItems('token-1', 'climate change')
  expect(fetchMock).toHaveBeenCalledOnce()
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/v1/items?q=climate+change&mode=SEMANTIC&limit=25')
  expect(init?.method).toBe('GET')
  expect(init?.headers).toEqual({ Authorization: 'Bearer token-1' })
})

test('R-3: special characters round-trip through the query string unchanged', async () => {
  const fetchMock = stubFetch()
  const text = 'a&b #c =d 100% æøå'
  await searchItems('token', text)
  const url = new URL(fetchMock.mock.calls[0][0], 'https://dashboard.test')
  expect(url.pathname).toBe('/v1/items')
  expect(url.searchParams.get('q')).toBe(text)
  expect(url.searchParams.get('mode')).toBe('SEMANTIC')
  expect(url.searchParams.get('limit')).toBe('25')
  expect(url.searchParams.has('cursor')).toBe(false)
})

test.each(['KEYWORD', 'SEMANTIC', 'HYBRID'] as const)('BAC-65 Decision 2: sends the chosen mode %s, on later pages too', async (mode) => {
  const fetchMock = stubFetch()
  await searchItems('token', 'climate', undefined, mode)
  await searchItems('token', 'climate', 'offset:25', mode)
  expect(fetchMock.mock.calls.map(([url]) => new URL(url, 'https://dashboard.test').searchParams.get('mode'))).toEqual([mode, mode])
})

test('R-9: with a cursor the same path plus cursor=', async () => {
  const fetchMock = stubFetch()
  await searchItems('token', 'climate', 'offset:25')
  expect(fetchMock.mock.calls[0][0]).toBe('/v1/items?q=climate&mode=SEMANTIC&limit=25&cursor=offset%3A25')
})

test.each([
  ['an item without matchedChunk, no nextCursor', { items: [item] }],
  ['an item with matchedChunk, nextCursor string', { items: [{ ...item, score: 0.8, matchedChunk: { position: 0, textOrigin: 'TITLE', snippet: 's' } }], nextCursor: 'c' }],
  ['no items, nextCursor null', { items: [], nextCursor: null }],
])('R-12: guard accepts %s', (_name, page) => {
  expect(isSearchPage(page)).toBe(true)
})

test.each([
  ['a missing title', { items: [{ ...item, title: undefined }] }],
  ['a non-string snippet', { items: [{ ...item, matchedChunk: { snippet: 3 } }] }],
  ['a null matchedChunk', { items: [{ ...item, matchedChunk: null }] }],
  ['a numeric nextCursor', { items: [item], nextCursor: 25 }],
  ['no items array', { nextCursor: null }],
])('R-12: guard rejects %s', (_name, page) => {
  expect(isSearchPage(page)).toBe(false)
})

test.each([
  [503, 'UNAVAILABLE'],
  [422, 'VALIDATION_FAILED'],
])('R-8, R-11: a %i reaches the caller as ApiError with its code, without the query', async (status, code) => {
  stubFetch(() => new Response(JSON.stringify({ status, code, title: 'T', detail: 'D' }), { status, headers: { 'Content-Type': 'application/problem+json' } }))
  const error = await searchItems('token', 'QUERY-MARKER').catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({ status, code })
  expect(String((error as Error).message)).not.toContain('QUERY-MARKER')
  expect(String((error as Error).stack)).not.toContain('QUERY-MARKER')
})
