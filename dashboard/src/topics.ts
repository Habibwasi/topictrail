// Topics list and a topic's items (BAC-61 R-2, R-3, R-6). Topic names and item titles go only
// into React state: never into a URL, a storage area, the console or an error message (R-15).
import { ApiError, apiRequest, messageFor } from './api'
import { isSearchPage, type SearchPage } from './search'

export const TOPIC_ITEMS_PAGE_SIZE = 25
/** BAC-93 R-18: a shelf on the topic list shows this many items. */
export const SHELF_SIZE = 4

export interface Topic {
  id: string
  /** `null` for a topic that lost a member and isn't rebuilt yet (BAC-57 R-22). */
  name: string | null
  itemCount: number
  isStale: boolean
  hasSummary: boolean
  updatedAt: string
}

/** R-2: `GET /v1/topics`, in the server's order (largest first). */
export async function listTopics(idToken: string): Promise<Topic[]> {
  const { topics } = await apiRequest(idToken, '/topics', { guard: isTopicList })
  return topics
}

/** R-6: `GET /v1/items?topicId=…&limit=25`, plus `cursor` for the next page. Never cached.
 * BAC-93 R-18: shelves pass a smaller `limit` (the server accepts 1 to 100) and a `signal`. */
export function loadTopicItems(idToken: string, topicId: string, cursor?: string, limit: number = TOPIC_ITEMS_PAGE_SIZE, signal?: AbortSignal): Promise<SearchPage> {
  const params = new URLSearchParams({ topicId, limit: String(limit) })
  if (cursor !== undefined) params.set('cursor', cursor)
  return apiRequest(idToken, `/items?${params.toString()}`, { guard: isSearchPage, cache: 'no-store', signal })
}

export function isTopicList(value: unknown): value is { topics: Topic[] } {
  return typeof value === 'object' && value !== null && 'topics' in value && Array.isArray(value.topics) && value.topics.every(isTopic)
}

function isTopic(value: unknown): value is Topic {
  if (typeof value !== 'object' || value === null) return false
  return 'id' in value && typeof value.id === 'string'
    && 'name' in value && (value.name === null || typeof value.name === 'string')
    && 'itemCount' in value && typeof value.itemCount === 'number'
    && 'isStale' in value && typeof value.isStale === 'boolean'
    && 'hasSummary' in value && typeof value.hasSummary === 'boolean'
    && 'updatedAt' in value && typeof value.updatedAt === 'string'
}

/** R-3: a message by status and problem `code`; never the problem's `title` or `detail`. */
export function topicsMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503 || error.code === 'UNAVAILABLE') return 'Topics aren\'t available right now.'
    if (error.status === 404 || error.status === 422) return 'Topics aren\'t available yet.'
  }
  return messageFor(error, { badResponse: 'The server returned an unexpected result.' })
}
