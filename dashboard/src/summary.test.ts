import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, apiRequest } from './api'
import { loadItems } from './items'
import { searchItems } from './search'
import {
  expandSummary, formatTimestamp, getSummary, isSummary, POLL_INTERVAL_MS, POLL_TIMEOUT_MS, requestSummary,
  startPolling, summaryMessage, type Summary,
} from './summary'
import { loadTopicItems } from './topics'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const summary = (generatedAt = '2026-11-28T10:00:00Z'): Summary => ({
  overview: 'An overview.',
  sections: [{ heading: 'Heading', body: 'Body.' }],
  sources: [{ contentItemId: 'i1', title: 'Source one', sourceUrl: 'https://example.test/1', sourceTimestampSec: null }],
  generatedAt,
  isStale: false,
})

function problem(status: number, body: object = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

type Call = [string, RequestInit]
const callsOf = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls as unknown as Call[]

test('R-7, R-8, R-11: getSummary, requestSummary and expandSummary use GET, POST and POST; an id is encoded', async () => {
  const fetchMock = vi.fn(async (url: string) => (url.endsWith('/summary') && fetchMock.mock.calls.length === 2 ? new Response(null, { status: 202 }) : Response.json(summary())))
  vi.stubGlobal('fetch', fetchMock)
  await getSummary('tok', 'a/b?c')
  await requestSummary('tok', 'a/b?c')
  await expandSummary('tok', 'a/b?c')
  const calls = callsOf(fetchMock)
  expect(calls.map(([url, init]) => [init.method, url])).toEqual([
    ['GET', '/v1/topics/a%2Fb%3Fc/summary'],
    ['POST', '/v1/topics/a%2Fb%3Fc/summary'],
    ['POST', '/v1/topics/a%2Fb%3Fc/summary/expand'],
  ])
})

test('R-9: the guard accepts a full summary with and without sourceIds and sourceTimestampSec, and ignores extra fields', () => {
  expect(isSummary(summary())).toBe(true)
  const withIds = { ...summary(), sections: [{ heading: 'h', body: 'b', sourceIds: ['i1', 'unknown'] }], extra: 1 }
  expect(isSummary(withIds)).toBe(true)
  const bare = { ...summary(), sources: [{ contentItemId: 'i1', title: 't', sourceUrl: 'https://e.test' }] }
  expect(isSummary(bare)).toBe(true)
})

test('R-9: the guard rejects empty sources, a missing generatedAt, a section without body and a non-array sourceIds', () => {
  const noDate = Object.fromEntries(Object.entries(summary()).filter(([name]) => name !== 'generatedAt'))
  expect(isSummary({ ...summary(), sources: [] })).toBe(false)
  expect(isSummary(noDate)).toBe(false)
  expect(isSummary({ ...summary(), sections: [{ heading: 'h' }] })).toBe(false)
  expect(isSummary({ ...summary(), sections: [{ heading: 'h', body: 'b', sourceIds: 'i1' }] })).toBe(false)
  expect(isSummary({ ...summary(), sections: [{ heading: 'h', body: 'b', sourceIds: [1] }] })).toBe(false)
  expect(isSummary({ ...summary(), isStale: 'no' })).toBe(false)
  expect(isSummary(null)).toBe(false)
})

test('R-9: the guard rejects a sourceTimestampSec of -1, NaN and "5" and accepts 0, 195, null and absent', () => {
  const withStamp = (sourceTimestampSec: unknown) => ({
    ...summary(),
    sources: [{ contentItemId: 'i1', title: 't', sourceUrl: 'https://e.test', sourceTimestampSec }],
  })
  for (const bad of [-1, Number.NaN, '5', Infinity]) expect(isSummary(withStamp(bad))).toBe(false)
  for (const good of [0, 195, null, undefined]) expect(isSummary(withStamp(good))).toBe(true)
})

test('R-9: formatTimestamp(195) is "3:15" and formatTimestamp(3723) is "1:02:03"', () => {
  expect(formatTimestamp(195)).toBe('3:15')
  expect(formatTimestamp(3723)).toBe('1:02:03')
  expect(formatTimestamp(0)).toBe('0:00')
  expect(formatTimestamp(3600)).toBe('1:00:00')
})

test('R-13: summaryMessage for 403 (any code but CONSENT_REQUIRED), consent, 429, 503, network and a guard failure', () => {
  const disabled = 'Summaries are not switched on for this account.'
  expect(summaryMessage(new ApiError(403, 'SUMMARIES_DISABLED'))).toBe(disabled)
  expect(summaryMessage(new ApiError(403, ''))).toBe(disabled)
  expect(summaryMessage(new ApiError(403, 'CONSENT_REQUIRED'))).toBe('Give consent in the TopicTrail extension first.')
  expect(summaryMessage(new ApiError(429, 'RATE_LIMITED'))).toBe('Too many requests. Try again in a minute.')
  expect(summaryMessage(new ApiError(503, 'UNAVAILABLE'))).toBe('Summaries aren\'t available right now.')
  expect(summaryMessage(new ApiError(503, ''))).toBe('Summaries aren\'t available right now.')
  expect(summaryMessage(new ApiError(0, 'NETWORK'))).toBe('Could not reach the API server.')
  expect(summaryMessage(new ApiError(401, 'UNAUTHENTICATED'))).toBe('Your session has expired. Sign in again.')
  expect(summaryMessage(new ApiError(200, 'BAD_RESPONSE'))).toBe('The server returned an unexpected result.')
  expect(summaryMessage(new ApiError(500, 'INTERNAL'))).toBe('Something went wrong. Try again.')
  expect(summaryMessage(new TypeError('x'))).toBe('Something went wrong. Try again.')
})

test('R-13: a problem title or detail never reaches the message', async () => {
  const marker = 'SECRET-MARKER'
  vi.stubGlobal('fetch', vi.fn(async () => problem(500, { title: marker, detail: marker, code: 'INTERNAL' })))
  const error = await getSummary('tok', 't').then(() => undefined, (reason: unknown) => reason)
  expect(summaryMessage(error)).not.toContain(marker)
})

test('R-15: apiRequest passes cache to fetch; topic items, summary, request and expand use no-store; library and search do not', async () => {
  const fetchMock = vi.fn(async (url: string) => (url.startsWith('/v1/topics') ? Response.json(summary()) : Response.json({ items: [] })))
  vi.stubGlobal('fetch', fetchMock)
  await apiRequest('tok', '/items', { cache: 'reload' })
  await loadTopicItems('tok', 't')
  await getSummary('tok', 't')
  await requestSummary('tok', 't')
  await expandSummary('tok', 't')
  await loadItems('tok')
  await searchItems('tok', 'text')
  const caches = callsOf(fetchMock).map(([, init]) => init.cache)
  expect(caches).toEqual(['reload', 'no-store', 'no-store', 'no-store', 'no-store', undefined, undefined])
})

// ---- startPolling (R-12), fake timers ----

beforeEach(() => vi.useFakeTimers())

interface Harness {
  fetchMock: ReturnType<typeof vi.fn>
  getToken: ReturnType<typeof vi.fn>
  onSuccess: ReturnType<typeof vi.fn>
  onTimeout: ReturnType<typeof vi.fn>
  onError: ReturnType<typeof vi.fn>
  stop: () => void
}

function poll(answer: () => Promise<Response>, baseline: string | null = 'old', getToken = vi.fn(async () => 'tok')): Harness {
  const fetchMock = vi.fn(answer)
  vi.stubGlobal('fetch', fetchMock)
  const onSuccess = vi.fn()
  const onTimeout = vi.fn()
  const onError = vi.fn()
  const stop = startPolling({ getToken, topicId: 't', baseline, onSuccess, onTimeout, onError })
  return { fetchMock, getToken, onSuccess, onTimeout, onError, stop }
}

const quiet = async (h: Harness, ms: number) => {
  const before = h.fetchMock.mock.calls.length
  await vi.advanceTimersByTimeAsync(ms)
  expect(h.fetchMock.mock.calls.length).toBe(before)
}

test('R-12 (a): the first GET waits one interval; a new generatedAt calls onSuccess once, then no timers or requests remain', async () => {
  const answers = [summary('old'), summary('old'), summary('new')]
  const h = poll(async () => Response.json(answers.shift()))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1)
  expect(h.fetchMock).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2)
  expect(h.fetchMock).toHaveBeenCalledTimes(3)
  expect(h.onSuccess).toHaveBeenCalledTimes(1)
  expect(h.onSuccess.mock.calls[0][0].generatedAt).toBe('new')
  expect(vi.getTimerCount()).toBe(0)
  await quiet(h, POLL_TIMEOUT_MS)
  expect(h.onTimeout).not.toHaveBeenCalled()
})

test('R-12 (a): with no baseline any valid summary ends polling', async () => {
  const h = poll(async () => Response.json(summary('whatever')), null)
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  expect(h.onSuccess).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('R-12 (b): the same generatedAt and 404 keep polling; after timeoutMs onTimeout is called once and no more requests are sent', async () => {
  let count = 0
  const h = poll(async () => (count++ % 2 === 0 ? Response.json(summary('old')) : problem(404, { code: 'NOT_FOUND' })))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4)
  expect(h.fetchMock).toHaveBeenCalledTimes(4)
  expect(h.onSuccess).not.toHaveBeenCalled()
  expect(h.onError).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(POLL_TIMEOUT_MS)
  expect(h.onTimeout).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
  await quiet(h, POLL_TIMEOUT_MS)
  expect(h.onTimeout).toHaveBeenCalledTimes(1)
})

test('R-12 (b): a GET that never resolves still ends in onTimeout at the deadline, and its late answer calls nothing', async () => {
  let release: (response: Response) => void = () => undefined
  const h = poll(() => new Promise<Response>((resolve) => { release = resolve }))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(POLL_TIMEOUT_MS)
  expect(h.onTimeout).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
  await vi.advanceTimersByTimeAsync(0)
  release(Response.json(summary('new')))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3)
  expect(h.onSuccess).not.toHaveBeenCalled()
  expect(h.onTimeout).toHaveBeenCalledTimes(1)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
})

test.each([
  ['500', () => problem(500, { code: 'INTERNAL' })],
  ['401', () => problem(401, { code: 'UNAUTHENTICATED' })],
  ['a guard failure', () => Response.json({ nope: true })],
])('R-12 (c): %s calls onError once and stops', async (_name, answer) => {
  const h = poll(async () => answer())
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  expect(h.onError).toHaveBeenCalledTimes(1)
  expect(h.onError.mock.calls[0][0]).toBeInstanceOf(ApiError)
  expect(vi.getTimerCount()).toBe(0)
  await quiet(h, POLL_TIMEOUT_MS)
  expect(h.onError).toHaveBeenCalledTimes(1)
})

test('R-12 (c): a rejected getToken and a plain Error from fetch call onError once and stop', async () => {
  const rejected = poll(async () => Response.json(summary('new')), 'old', vi.fn(async () => { throw new Error('token') }))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  expect(rejected.onError).toHaveBeenCalledTimes(1)
  expect(rejected.fetchMock).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)

  const odd = poll(async () => { throw new RangeError('plain') })
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  // fetch throwing is a network ApiError; either way one onError and a stop.
  expect(odd.onError).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('R-12 (d): stop() while a GET is pending drops its answer and leaves no timer', async () => {
  let release: (response: Response) => void = () => undefined
  const h = poll(() => new Promise<Response>((resolve) => { release = resolve }))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  h.stop()
  expect(vi.getTimerCount()).toBe(0)
  release(Response.json(summary('new')))
  await vi.advanceTimersByTimeAsync(POLL_TIMEOUT_MS)
  expect(h.onSuccess).not.toHaveBeenCalled()
  expect(h.onTimeout).not.toHaveBeenCalled()
  expect(h.onError).not.toHaveBeenCalled()
})

test('R-12 (d): stop() clears both the poll timer and the deadline timer', () => {
  const h = poll(async () => Response.json(summary('old')))
  expect(vi.getTimerCount()).toBe(2)
  h.stop()
  expect(vi.getTimerCount()).toBe(0)
})

test('R-12: never two GETs in flight; the next one starts only after the previous one resolved', async () => {
  const releases: Array<(response: Response) => void> = []
  const h = poll(() => new Promise<Response>((resolve) => { releases.push(resolve) }))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  releases[0](Response.json(summary('old')))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1)
  expect(h.fetchMock).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(h.fetchMock).toHaveBeenCalledTimes(2)
  h.stop()
})

test('R-12: a fresh token is requested for every GET', async () => {
  const h = poll(async () => Response.json(summary('old')))
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3)
  expect(h.getToken).toHaveBeenCalledTimes(3)
  expect(h.fetchMock).toHaveBeenCalledTimes(3)
  h.stop()
})
