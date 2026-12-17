// One request helper for every /v1 call (BAC-59 R-15 to R-18, R-20).
// Keeps only the status and problem `code` of an error: a problem's title, detail and
// errors, and any response body, never reach the page or the console.

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** A `BAD_RESPONSE` whose body wasn't JSON at all — lets call sites keep a distinct message. */
  readonly notJson?: boolean

  constructor(status: number, code: string, notJson?: boolean) {
    super(`API request failed (${code})`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.notJson = notJson
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Passed to `fetch`; BAC-61 R-15 uses `'no-store'` so topic and summary text never sits in the HTTP cache. */
  cache?: RequestCache
  /** Passed to `fetch`; BAC-93 R-18 aborts the shelf requests when the topics page unmounts. */
  signal?: AbortSignal
}

export function apiRequest<T>(idToken: string, path: string, options: RequestOptions & { guard: (value: unknown) => value is T }): Promise<T>
export function apiRequest(idToken: string, path: string, options: RequestOptions): Promise<void>
export async function apiRequest<T>(
  idToken: string,
  path: string,
  { method = 'GET', body, cache, signal, guard }: RequestOptions & { guard?: (value: unknown) => value is T },
): Promise<T | void> {
  const response = await send(idToken, path, method, body, cache, signal)
  if (!guard) return

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError(response.status, 'BAD_RESPONSE', true)
  }
  if (!guard(payload)) throw new ApiError(response.status, 'BAD_RESPONSE')
  return payload
}

export interface Download {
  blob: Blob
  filename: string
}

const MAX_FILENAME = 100

/**
 * R-26: a `GET` whose body is a JSON file. Same token header and error mapping as `apiRequest`,
 * but the body is returned as a `Blob`, never parsed or inspected. A response that isn't
 * `application/json` (e.g. an HTML fallback page) is a `BAD_RESPONSE`, not a file.
 */
export async function apiDownload(idToken: string, path: string, fallbackName: string): Promise<Download> {
  const response = await send(idToken, path, 'GET')
  const mediaType = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json') throw new ApiError(response.status, 'BAD_RESPONSE', true)
  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    throw new ApiError(0, 'NETWORK')
  }
  return { blob, filename: downloadName(response.headers.get('Content-Disposition'), fallbackName) }
}

/**
 * `filename="…"` from `Content-Disposition`: only letters, digits, `.`, `-` and `_` kept, no
 * leading dots or repeated `.json`, always ending in `.json`, at most 100 characters; otherwise `fallbackName`.
 */
function downloadName(header: string | null, fallbackName: string): string {
  const quoted = /filename="([^"]*)"/i.exec(header ?? '')
  const base = (quoted ? quoted[1] : '')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .replace(/(\.json)+$/i, '')
    .replace(/^\.+/, '')
    .slice(0, MAX_FILENAME - '.json'.length)
  return /[A-Za-z0-9]/.test(base) ? `${base}.json` : fallbackName
}

/** A request whose answer is only its status (R-29). Errors as in `apiRequest`. */
export async function apiStatus(idToken: string, path: string, method: NonNullable<RequestOptions['method']>): Promise<number> {
  return (await send(idToken, path, method)).status
}

/** The fetch every call shares: a thrown fetch is `NETWORK`, a non-2xx status an `ApiError`. */
async function send(idToken: string, path: string, method: NonNullable<RequestOptions['method']>, body?: unknown, cache?: RequestCache, signal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${idToken}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(`/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(cache === undefined ? {} : { cache }),
      ...(signal === undefined ? {} : { signal }),
    })
  } catch {
    throw new ApiError(0, 'NETWORK')
  }
  if (!response.ok) throw new ApiError(response.status, await problemCode(response))
  return response
}

async function problemCode(response: Response): Promise<string> {
  if (!(response.headers.get('Content-Type') ?? '').includes('application/problem+json')) return ''
  const payload: unknown = await response.json().catch(() => undefined)
  return typeof payload === 'object' && payload !== null && 'code' in payload && typeof payload.code === 'string' ? payload.code : ''
}

export interface MessageOverrides {
  network?: string
  notFound?: string
  validation?: string
  badResponse?: string
  fallback?: string
}

const GENERIC = 'Something went wrong. Try again.'
export const CONSENT_REQUIRED_MESSAGE = 'Give consent in the TopicTrail extension first.'

/** R-15: a friendly message by problem `code`, falling back on the HTTP status. */
export function messageFor(error: unknown, overrides: MessageOverrides = {}): string {
  if (!(error instanceof ApiError)) return overrides.fallback ?? GENERIC
  const { code, status } = error
  if (code === 'NETWORK') return overrides.network ?? 'Could not reach the API server.'
  // BAC-42 R-19: signing in again won't help, so say why instead.
  if (code === 'SIGNUP_CLOSED') return 'This Google account isn\'t allowed to use TopicTrail yet.'
  if (code === 'UNAUTHENTICATED' || status === 401) return 'Your session has expired. Sign in again.'
  if (code === 'CONSENT_REQUIRED') return CONSENT_REQUIRED_MESSAGE
  if ((code === 'NOT_FOUND' || status === 404) && overrides.notFound) return overrides.notFound
  if (code === 'VALIDATION_FAILED' || status === 422) return overrides.validation ?? 'The server didn\'t accept this change.'
  if (code === 'RATE_LIMITED' || status === 429) return 'Too many requests. Try again in a minute.'
  if (code === 'BAD_RESPONSE' && overrides.badResponse) return overrides.badResponse
  return overrides.fallback ?? GENERIC
}
