// Search over the user's items (BAC-60), in the mode the user picks (BAC-65 Decision 2). The search text goes only into this one
// request's query string; it is never put into an error message or logged (R-8).
import { apiRequest } from './api'
import { isCapturedItem, type CapturedItem } from './items'

/** The API's search modes (BAC-55, BAC-56). HYBRID is the API's own default since BAC-55. */
export const SEARCH_MODES = ['HYBRID', 'KEYWORD', 'SEMANTIC'] as const
export type SearchMode = (typeof SEARCH_MODES)[number]
export const DEFAULT_SEARCH_MODE: SearchMode = 'HYBRID'
export const SEARCH_PAGE_SIZE = 25

export interface SearchResult extends CapturedItem {
  matchedChunk?: { snippet: string }
}

export interface SearchPage {
  items: SearchResult[]
  nextCursor?: string | null
}

/** R-3, R-9: `GET /v1/items?q=…&mode=…&limit=25`, plus `cursor` for the next page (same mode as the first). */
export function searchItems(idToken: string, text: string, cursor?: string, mode: SearchMode = DEFAULT_SEARCH_MODE): Promise<SearchPage> {
  const params = new URLSearchParams({ q: text, mode, limit: String(SEARCH_PAGE_SIZE) })
  if (cursor !== undefined) params.set('cursor', cursor)
  return apiRequest(idToken, `/items?${params.toString()}`, { guard: isSearchPage })
}

/** R-12: list items plus an optional `matchedChunk.snippet` and an optional `nextCursor`. */
export function isSearchPage(value: unknown): value is SearchPage {
  if (typeof value !== 'object' || value === null || !('items' in value) || !Array.isArray(value.items)) return false
  if ('nextCursor' in value && value.nextCursor !== null && typeof value.nextCursor !== 'string') return false
  return value.items.every((item: unknown) => isCapturedItem(item) && (!('matchedChunk' in item) || hasSnippet(item.matchedChunk)))
}

function hasSnippet(chunk: unknown): boolean {
  return typeof chunk === 'object' && chunk !== null && 'snippet' in chunk && typeof chunk.snippet === 'string'
}
