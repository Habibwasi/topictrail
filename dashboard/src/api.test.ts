import { afterEach, expect, test, vi } from 'vitest'
import { ApiError, apiDownload, apiRequest, messageFor } from './api'

afterEach(() => vi.unstubAllGlobals())

const isObject = (value: unknown): value is { ok: boolean } =>
  typeof value === 'object' && value !== null && 'ok' in value && typeof value.ok === 'boolean'

function problem(status: number, body: object): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

async function failureOf(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(() => undefined, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

test('sends the bearer token to /v1 and JSON with Content-Type only when there is a body', async () => {
  const fetchMock = vi.fn(async () => Response.json({ ok: true }))
  vi.stubGlobal('fetch', fetchMock)

  await expect(apiRequest('tok', '/settings', { guard: isObject })).resolves.toEqual({ ok: true })
  await apiRequest('tok', '/settings', { method: 'PATCH', body: { trackingPaused: true }, guard: isObject })

  expect(fetchMock.mock.calls[0]).toEqual(['/v1/settings', { method: 'GET', headers: { Authorization: 'Bearer tok' }, body: undefined }])
  expect(fetchMock.mock.calls[1]).toEqual(['/v1/settings', {
    method: 'PATCH',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: '{"trackingPaused":true}',
  }])
})

test('a thrown fetch becomes a network error with a friendly message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  const error = await failureOf(apiRequest('tok', '/settings', { guard: isObject }))
  expect(error.code).toBe('NETWORK')
  expect(messageFor(error)).toBe('Could not reach the API server.')
})

test('401 UNAUTHENTICATED asks the user to sign in again', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => problem(401, { type: 'about:blank', title: 'x', status: 401, code: 'UNAUTHENTICATED' })))
  const error = await failureOf(apiRequest('tok', '/settings', { guard: isObject }))
  expect(messageFor(error)).toBe('Your session has expired. Sign in again.')
})

test('401 SIGNUP_CLOSED says the account is not allowed, not that the session expired (BAC-42 R-19)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => problem(401, { type: 'about:blank', title: 'x', status: 401, code: 'SIGNUP_CLOSED' })))
  const error = await failureOf(apiRequest('tok', '/me', { guard: isObject }))
  expect(messageFor(error)).toBe('This Google account isn\'t allowed to use TopicTrail yet.')
})

test('401 ACCOUNT_DELETED maps like UNAUTHENTICATED (BAC-42 R-17)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => problem(401, { type: 'about:blank', title: 'x', status: 401, code: 'ACCOUNT_DELETED' })))
  const error = await failureOf(apiRequest('tok', '/settings', { guard: isObject }))
  expect(messageFor(error)).toBe('Your session has expired. Sign in again.')
})

test('a 422 problem keeps only status and code; title, detail and errors never reach the message', async () => {
  const marker = 'SECRET-MARKER'
  vi.stubGlobal('fetch', vi.fn(async () => problem(422, {
    type: 'about:blank', title: marker, status: 422, code: 'VALIDATION_FAILED', detail: marker,
    errors: [{ location: 'body.excludedSites[0]', message: marker }],
  })))
  const error = await failureOf(apiRequest('tok', '/settings', { method: 'PATCH', body: {}, guard: isObject }))
  expect(error.status).toBe(422)
  expect(error.code).toBe('VALIDATION_FAILED')
  const message = messageFor(error, { validation: 'The server didn\'t accept this site.' })
  expect(message).toBe('The server didn\'t accept this site.')
  expect(messageFor(error)).toBe('The server didn\'t accept this change.')
  expect(JSON.stringify(error)).not.toContain(marker)
  expect(error.message).not.toContain(marker)
  expect(Object.values(error).join(' ')).not.toContain(marker)
})

test('429 asks to wait; 500, 503 and a non-problem 502 HTML body get the generic message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => problem(429, { code: 'RATE_LIMITED', status: 429 })))
  expect(messageFor(await failureOf(apiRequest('tok', '/x', { guard: isObject })))).toBe('Too many requests. Try again in a minute.')

  for (const response of [
    () => problem(500, { code: 'INTERNAL', status: 500 }),
    () => problem(503, { code: 'UNAVAILABLE', status: 503 }),
    () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
  ]) {
    vi.stubGlobal('fetch', vi.fn(async () => response()))
    expect(messageFor(await failureOf(apiRequest('tok', '/x', { guard: isObject })))).toBe('Something went wrong. Try again.')
  }
})

test('a 200 HTML body or JSON failing the guard is an error and returns no data', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })))
  let error = await failureOf(apiRequest('tok', '/x', { guard: isObject }))
  expect(error.code).toBe('BAD_RESPONSE')
  expect(messageFor(error)).toBe('Something went wrong. Try again.')

  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: 'yes' })))
  error = await failureOf(apiRequest('tok', '/x', { guard: isObject }))
  expect(error.code).toBe('BAD_RESPONSE')
})

test('204 resolves undefined', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
  await expect(apiRequest('tok', '/items/abc', { method: 'DELETE' })).resolves.toBeUndefined()
})

test('call sites can override the not-found and network messages', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => problem(404, { code: 'NOT_FOUND', status: 404 })))
  const error = await failureOf(apiRequest('tok', '/items/abc', { method: 'DELETE' }))
  expect(messageFor(error, { notFound: 'This item was already deleted.' })).toBe('This item was already deleted.')
  expect(messageFor(new ApiError(0, 'NETWORK'), { network: 'Offline.' })).toBe('Offline.')
  expect(messageFor(new Error('raw'))).toBe('Something went wrong. Try again.')
})

// R-26: apiDownload
const file = (disposition: string | null, body = '{"formatVersion":1}', contentType = 'application/json') =>
  new Response(body, { status: 200, headers: { 'Content-Type': contentType, ...(disposition === null ? {} : { 'Content-Disposition': disposition }) } })

test('apiDownload sends the bearer token and returns the body as a Blob with the server filename', async () => {
  const fetchMock = vi.fn(async () => file('attachment; filename="topictrail-export-2026-11-24.json"'))
  vi.stubGlobal('fetch', fetchMock)
  const { blob, filename } = await apiDownload('tok', '/export', 'fallback.json')
  expect(fetchMock.mock.calls[0]).toEqual(['/v1/export', { method: 'GET', headers: { Authorization: 'Bearer tok' }, body: undefined }])
  expect(blob).toBeInstanceOf(Blob)
  expect(await blob.text()).toBe('{"formatVersion":1}')
  expect(filename).toBe('topictrail-export-2026-11-24.json')
})

test('apiDownload falls back for a missing or odd Content-Disposition; names are cleaned, capped and end in .json', async () => {
  const long = 'a'.repeat(1000)
  for (const [header, expected] of [
    [null, 'fallback.json'],
    ['attachment', 'fallback.json'],
    ['attachment; filename=unquoted.json', 'fallback.json'],
    ['attachment; filename=""', 'fallback.json'],
    ['attachment; filename="../.."', 'fallback.json'],
    ['attachment; filename=".json"', 'fallback.json'],
    ['attachment; filename="../../etc/pass wd.json"', 'etcpasswd.json'],
    ['attachment; filename=".hidden.json"', 'hidden.json'],
    ['attachment; filename="x.html"', 'x.html.json'],
    ['attachment; filename="Export.JSON"', 'Export.json'],
    ['attachment; filename="x.json.JSON"', 'x.json'],
    ['attachment; filename=".json.json"', 'fallback.json'],
    [`attachment; filename="${long}.json"`, `${'a'.repeat(95)}.json`],
  ] as const) {
    vi.stubGlobal('fetch', vi.fn(async () => file(header)))
    const { filename } = await apiDownload('tok', '/export', 'fallback.json')
    expect(filename).toBe(expected)
    expect(filename.length).toBeLessThanOrEqual(100)
  }
})

test('apiDownload accepts application/json with parameters and refuses any other 200 as a bad response', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => file(null, '{}', 'application/json; charset=utf-8')))
  await expect(apiDownload('tok', '/export', 'f.json')).resolves.toMatchObject({ filename: 'f.json' })

  for (const contentType of ['text/html', 'application/problem+json', '']) {
    vi.stubGlobal('fetch', vi.fn(async () => file('attachment; filename="x.json"', '<!doctype html>', contentType)))
    const error = await failureOf(apiDownload('tok', '/export', 'f.json'))
    expect(error.code).toBe('BAD_RESPONSE')
    expect(messageFor(error)).toBe('Something went wrong. Try again.')
  }
})

test('apiDownload maps 401, 500, 503 and a network error as apiRequest does', async () => {
  for (const [response, message] of [
    [() => problem(401, { code: 'UNAUTHENTICATED', status: 401 }), 'Your session has expired. Sign in again.'],
    [() => problem(500, { code: 'INTERNAL', status: 500, detail: 'trace' }), 'Something went wrong. Try again.'],
    [() => problem(503, { code: 'UNAVAILABLE', status: 503 }), 'Something went wrong. Try again.'],
  ] as const) {
    vi.stubGlobal('fetch', vi.fn(async () => response()))
    expect(messageFor(await failureOf(apiDownload('tok', '/export', 'f.json')))).toBe(message)
  }
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  expect((await failureOf(apiDownload('tok', '/export', 'f.json'))).code).toBe('NETWORK')
})
