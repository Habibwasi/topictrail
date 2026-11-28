import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from './api'
import { isTopicList, listTopics, loadTopicItems, topicsMessage } from './topics'

afterEach(() => vi.unstubAllGlobals())

const topic = { id: 't1', name: 'Rust', itemCount: 3, isStale: false, hasSummary: true, updatedAt: '2026-11-28T10:00:00Z' }

function problem(status: number, body: object): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(() => undefined, (reason: unknown) => reason)
}

test('R-2: listTopics(token) calls /v1/topics with the bearer token and keeps the server order', async () => {
  const smaller = { ...topic, id: 't0', itemCount: 1 }
  const fetchMock = vi.fn(async () => Response.json({ topics: [smaller, topic] }))
  vi.stubGlobal('fetch', fetchMock)
  const topics = await listTopics('tok')
  expect(topics.map((entry) => entry.id)).toEqual(['t0', 't1'])
  expect(fetchMock.mock.calls[0]).toEqual(['/v1/topics', { method: 'GET', headers: { Authorization: 'Bearer tok' }, body: undefined }])
})

test('R-2: the guard accepts a null name and rejects missing or mistyped fields', () => {
  expect(isTopicList({ topics: [topic, { ...topic, name: null }] })).toBe(true)
  expect(isTopicList({ topics: [] })).toBe(true)
  const without = (key: string) => Object.fromEntries(Object.entries(topic).filter(([name]) => name !== key))
  const noId = without('id')
  const noStale = without('isStale')
  const noHas = without('hasSummary')
  expect(isTopicList({ topics: [noId] })).toBe(false)
  expect(isTopicList({ topics: [{ ...topic, itemCount: '3' }] })).toBe(false)
  expect(isTopicList({ topics: [noStale] })).toBe(false)
  expect(isTopicList({ topics: [noHas] })).toBe(false)
  expect(isTopicList({ topics: [{ ...topic, updatedAt: 5 }] })).toBe(false)
  expect(isTopicList({ topics: 'x' })).toBe(false)
  expect(isTopicList(null)).toBe(false)
})

test('R-6: loadTopicItems(token, id) calls /v1/items?topicId=<id>&limit=25, with a cursor when given', async () => {
  const fetchMock = vi.fn(async () => Response.json({ items: [] }))
  vi.stubGlobal('fetch', fetchMock)
  await loadTopicItems('tok', 'abc')
  await loadTopicItems('tok', 'abc', 'next 1')
  expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/v1/items?topicId=abc&limit=25')
  expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe('/v1/items?topicId=abc&limit=25&cursor=next+1')
})

test('R-3: topicsMessage maps 404, 422, 429, 503 UNAVAILABLE and a plain 503 by status and code', () => {
  expect(topicsMessage(new ApiError(404, 'NOT_FOUND'))).toBe('Topics aren\'t available yet.')
  expect(topicsMessage(new ApiError(422, 'VALIDATION_FAILED'))).toBe('Topics aren\'t available yet.')
  expect(topicsMessage(new ApiError(429, 'RATE_LIMITED'))).toBe('Too many requests. Try again in a minute.')
  expect(topicsMessage(new ApiError(503, 'UNAVAILABLE'))).toBe('Topics aren\'t available right now.')
  expect(topicsMessage(new ApiError(503, ''))).toBe('Topics aren\'t available right now.')
  expect(topicsMessage(new ApiError(401, 'UNAUTHENTICATED'))).toBe('Your session has expired. Sign in again.')
  expect(topicsMessage(new ApiError(0, 'NETWORK'))).toBe('Could not reach the API server.')
  expect(topicsMessage(new ApiError(200, 'BAD_RESPONSE'))).toBe('The server returned an unexpected result.')
})

test('R-3: a problem title or detail never appears in the message', async () => {
  const marker = 'SECRET-MARKER'
  vi.stubGlobal('fetch', vi.fn(async () => problem(503, { title: marker, detail: marker, status: 503, code: 'UNAVAILABLE' })))
  const error = await failureOf(listTopics('tok'))
  expect(topicsMessage(error)).not.toContain(marker)
  expect(JSON.stringify(error)).not.toContain(marker)
  vi.stubGlobal('fetch', vi.fn(async () => problem(422, { title: marker, detail: marker, status: 422, code: 'VALIDATION_FAILED' })))
  expect(topicsMessage(await failureOf(loadTopicItems('tok', 'abc')))).not.toContain(marker)
})
