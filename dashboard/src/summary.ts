// Topic summaries (BAC-61 R-7 to R-13). Summary text lives only in React state; requests use
// `cache: 'no-store'` so it never sits in the HTTP cache (R-15). The shapes come from
// `openapi.yaml`, which says they may still change: this guard is the one place that knows them.
import { ApiError, apiRequest, CONSENT_REQUIRED_MESSAGE, messageFor } from './api'

export const POLL_INTERVAL_MS = 3000
export const POLL_TIMEOUT_MS = 5 * 60 * 1000

export interface SourceLink {
  contentItemId: string
  title: string
  sourceUrl: string
  sourceTimestampSec?: number | null
}

export interface SummarySection {
  heading: string
  body: string
  /** Assumption (BAC-17 open question 1): a subset of the summary's `sources` by `contentItemId`. */
  sourceIds?: string[]
}

export interface Summary {
  overview: string
  sections: SummarySection[]
  sources: SourceLink[]
  generatedAt: string
  isStale: boolean
}

const summaryPath = (topicId: string) => `/topics/${encodeURIComponent(topicId)}/summary`

export function getSummary(idToken: string, topicId: string): Promise<Summary> {
  return apiRequest(idToken, summaryPath(topicId), { guard: isSummary, cache: 'no-store' })
}

/** `202` has no body; the summary arrives later and is found by polling. */
export function requestSummary(idToken: string, topicId: string): Promise<void> {
  return apiRequest(idToken, summaryPath(topicId), { method: 'POST', cache: 'no-store' })
}

/** The longer version, with each section's `body` replaced. Quick: it is a stored read (BAC-17 R-14). */
export function expandSummary(idToken: string, topicId: string): Promise<Summary> {
  return apiRequest(idToken, `${summaryPath(topicId)}/expand`, { method: 'POST', guard: isSummary, cache: 'no-store' })
}

/** R-9: "m:ss" under an hour, "h:mm:ss" from an hour on. */
export function formatTimestamp(seconds: number): string {
  const whole = Math.floor(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/** R-9: strict about what the page needs, blind to extra fields. Empty `sources` fails. */
export function isSummary(value: unknown): value is Summary {
  if (typeof value !== 'object' || value === null) return false
  return 'overview' in value && typeof value.overview === 'string'
    && 'generatedAt' in value && typeof value.generatedAt === 'string'
    && 'isStale' in value && typeof value.isStale === 'boolean'
    && 'sections' in value && Array.isArray(value.sections) && value.sections.every(isSection)
    && 'sources' in value && Array.isArray(value.sources) && value.sources.length > 0 && value.sources.every(isSource)
}

function isSection(value: unknown): value is SummarySection {
  if (typeof value !== 'object' || value === null) return false
  if (!('heading' in value && typeof value.heading === 'string' && 'body' in value && typeof value.body === 'string')) return false
  return !('sourceIds' in value) || (Array.isArray(value.sourceIds) && value.sourceIds.every((id: unknown) => typeof id === 'string'))
}

function isSource(value: unknown): value is SourceLink {
  if (typeof value !== 'object' || value === null) return false
  if (!('contentItemId' in value && typeof value.contentItemId === 'string'
    && 'title' in value && typeof value.title === 'string'
    && 'sourceUrl' in value && typeof value.sourceUrl === 'string')) return false
  if (!('sourceTimestampSec' in value) || value.sourceTimestampSec === null || value.sourceTimestampSec === undefined) return true
  return typeof value.sourceTimestampSec === 'number' && Number.isFinite(value.sourceTimestampSec) && value.sourceTimestampSec >= 0
}

export const SUMMARIES_DISABLED_MESSAGE = 'Summaries are not switched on for this account.'
/** R-13: a `404` on `POST …/summary` (topic gone, or the summary routes not deployed yet). */
export const SUMMARIES_NOT_AVAILABLE_MESSAGE = 'Summaries aren\'t available yet.'

/** Assumption (BAC-17 R-18, open question 13): a refusal because summaries are off is a 403 that isn't `CONSENT_REQUIRED`. */
export function isSummariesDisabled(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code !== 'CONSENT_REQUIRED'
}

/** R-13: a message by status and problem `code`; never the problem's `title` or `detail`. */
export function summaryMessage(error: unknown): string {
  if (isSummariesDisabled(error)) return SUMMARIES_DISABLED_MESSAGE
  if (error instanceof ApiError) {
    if (error.code === 'CONSENT_REQUIRED') return CONSENT_REQUIRED_MESSAGE
    if (error.status === 503 || error.code === 'UNAVAILABLE') return 'Summaries aren\'t available right now.'
  }
  return messageFor(error, { badResponse: 'The server returned an unexpected result.' })
}

export const POLL_TIMEOUT_MESSAGE = 'The summary is taking longer than expected. Try again later.'

interface PollOptions {
  getToken: () => Promise<string>
  topicId: string
  /** `generatedAt` of the summary shown when polling starts; `null` when none was shown. */
  baseline: string | null
  onSuccess: (summary: Summary) => void
  onTimeout: () => void
  onError: (error: unknown) => void
  intervalMs?: number
  timeoutMs?: number
}

/**
 * R-12: ask for the summary every `intervalMs` until one with a new `generatedAt` appears. One
 * deadline timer ends it in a timeout even if a GET never answers; the next GET is scheduled only
 * after the previous one answered, so requests never overlap. Returns `stop()`, after which no
 * callback is called and no timer is left.
 */
export function startPolling({
  getToken, topicId, baseline, onSuccess, onTimeout, onError,
  intervalMs = POLL_INTERVAL_MS, timeoutMs = POLL_TIMEOUT_MS,
}: PollOptions): () => void {
  let stopped = false
  let pollTimer: ReturnType<typeof setTimeout> | undefined

  // The one deadline timer (R-12): set now, cleared by stop().
  const deadlineTimer = setTimeout(() => {
    stop()
    onTimeout()
  }, timeoutMs)
  const stop = () => {
    stopped = true
    clearTimeout(pollTimer)
    clearTimeout(deadlineTimer)
  }
  const scheduleNext = () => { pollTimer = setTimeout(() => void poll(), intervalMs) }

  async function poll() {
    if (stopped) return
    let summary: Summary
    try {
      summary = await getSummary(await getToken(), topicId)
    } catch (error) {
      if (stopped) return
      // 404 is "not there yet" (BAC-17 R-14a: a rebuild after a deletion); anything else ends polling.
      if (error instanceof ApiError && error.status === 404) return scheduleNext()
      stop()
      return onError(error)
    }
    if (stopped) return
    if (baseline !== null && summary.generatedAt === baseline) return scheduleNext()
    stop()
    onSuccess(summary)
  }

  scheduleNext()
  return stop
}
