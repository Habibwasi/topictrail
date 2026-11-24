import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from './api'
import { dayRangeToInstants, deleteItem, deleteItems, getSettings, normalizeHost, revokeConsent, updateSettings } from './privacy'

afterEach(() => vi.unstubAllGlobals())

const settings = { engagementThreshold: 0.1, continuationTimeSec: 5, excludedSites: ['mail.google.com'], trackingPaused: true, archiveGeneration: 3, updatedAt: '2026-11-20T10:00:00Z' }

function stubFetch(response: () => Response) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => response())
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

test('the test run uses the Europe/Copenhagen time zone', () => {
  expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120)
  expect(new Date(2026, 11, 1).getTimezoneOffset()).toBe(-60)
})

test('updateSettings sends PATCH /v1/settings with exactly the given body and returns the settings', async () => {
  const fetchMock = stubFetch(() => Response.json(settings))
  await expect(updateSettings('tok', { trackingPaused: true })).resolves.toEqual(settings)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/v1/settings')
  expect(init?.method).toBe('PATCH')
  expect(init?.body).toBe('{"trackingPaused":true}')
})

test('revokeConsent, deleteItem and deleteItems use the contract methods and paths', async () => {
  let fetchMock = stubFetch(() => Response.json(settings))
  await revokeConsent('tok')
  expect(fetchMock.mock.calls[0][0]).toBe('/v1/consent')
  expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE')

  fetchMock = stubFetch(() => new Response(null, { status: 204 }))
  await expect(deleteItem('tok', 'id')).resolves.toBeUndefined()
  expect(fetchMock.mock.calls[0][0]).toBe('/v1/items/id')
  expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE')
  expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined()

  fetchMock = stubFetch(() => Response.json({ deletedCount: 4, archiveGeneration: 5 }))
  await expect(deleteItems('tok', { all: true })).resolves.toEqual({ deletedCount: 4, archiveGeneration: 5 })
  expect(fetchMock.mock.calls[0][0]).toBe('/v1/items/delete')
  expect(fetchMock.mock.calls[0][1]?.method).toBe('POST')
  expect(fetchMock.mock.calls[0][1]?.body).toBe('{"all":true}')
})

test.each([
  [' MyBank.COM. ', 'mybank.com'],
  ['https://user:pw@Example.com:8443/a?b#c', 'example.com'],
  ['bücher.de', 'xn--bcher-kva.de'],
  ['sub.example.co.uk', 'sub.example.co.uk'],
  ['example.com:8443', 'example.com'],
  ['http://example.com/path', 'example.com'],
])('normalizeHost(%j) → %s', (input, host) => {
  expect(normalizeHost(input)).toEqual({ host })
})

test.each([
  '',
  '   ',
  'not a host!',
  '-bad.com',
  'bad-.com',
  `${'a'.repeat(64)}.com`,
  `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}.e`,
  'javascript:alert(1)',
  'javascript://bank.com',
  'mailto:x@bank.com',
  'user@bank.com',
  'ftp://example.com',
])('normalizeHost refuses %j', (input) => {
  expect(normalizeHost(input)).toEqual({ error: 'invalid' })
})

test('a 254-character host is refused, 253 is accepted', () => {
  const host253 = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`
  expect(host253).toHaveLength(253)
  expect(normalizeHost(host253)).toEqual({ host: host253 })
  expect(normalizeHost(`${host253}e`)).toEqual({ error: 'invalid' })
})

test('dayRangeToInstants turns local days into a half-open UTC range', () => {
  expect(dayRangeToInstants('2026-10-01', '2026-10-07')).toEqual({ from: '2026-09-30T22:00:00.000Z', to: '2026-10-07T22:00:00.000Z' })
})

test('dayRangeToInstants across the October daylight-saving change', () => {
  expect(dayRangeToInstants('2026-10-25', '2026-10-25')).toEqual({ from: '2026-10-24T22:00:00.000Z', to: '2026-10-25T23:00:00.000Z' })
})

test('dayRangeToInstants: same day is one day; reversed or empty fields are errors', () => {
  expect(dayRangeToInstants('2026-11-20', '2026-11-20')).toEqual({ from: '2026-11-19T23:00:00.000Z', to: '2026-11-20T23:00:00.000Z' })
  expect(dayRangeToInstants('2026-11-21', '2026-11-20')).toEqual({ error: 'order' })
  expect(dayRangeToInstants('', '2026-11-20')).toEqual({ error: 'missing' })
  expect(dayRangeToInstants('2026-11-20', '')).toEqual({ error: 'missing' })
})

test('the settings guard rejects a body without excludedSites or with trackingPaused as a string', async () => {
  const withoutSites: Partial<typeof settings> = { ...settings }
  delete withoutSites.excludedSites
  for (const body of [withoutSites, { ...settings, trackingPaused: 'true' }]) {
    stubFetch(() => Response.json(body))
    const error: unknown = await getSettings('tok').catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('BAD_RESPONSE')
  }
})
