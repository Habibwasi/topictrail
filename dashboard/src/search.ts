// Semantic search over the user's items (BAC-60). The search text goes only into this one
// request's query string; it is never put into an error message or logged (R-8).
import { apiRequest } from './api'
import { isCapturedItem, type CapturedItem } from './items'

/**
 * Since BAC-55 a missing mode means HYBRID on the API. The dashboard still sends SEMANTIC
 * until BAC-60's follow-up adds the mode switch (Decision 2).
 */
export const SEARCH_MODE = 'SEMANTIC'
export const SEARCH_PAGE_SIZE = 25

export interface SearchResult extends CapturedItem {
  matchedChunk?: { snippet: string }
}

export interface SearchPage {
  items: SearchResult[]
  nextCursor?: string | null
}

/** R-3, R-9: `GET /v1/items?q=…&mode=SEMANTIC&limit=25`, plus `cursor` for the next page. */
export function searchItems(idToken: string, text: string, cursor?: string): Promise<SearchPage> {
  const params = new URLSearchParams({ q: text, mode: SEARCH_MODE, limit: String(SEARCH_PAGE_SIZE) })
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
