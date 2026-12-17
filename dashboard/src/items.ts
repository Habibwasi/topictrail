import { ApiError, apiRequest } from './api'

export interface CapturedItem {
  id: string
  title: string
  platform: string
  sourceUrl: string
  capturedAt: string
}

/** Items per library page; Load more asks for the next page (BAC-95 R-1). */
export const LIBRARY_PAGE_SIZE = 50

/** One page of the library, newest first, and the cursor of the next page (`null`: no more). */
export interface ItemPage {
  items: CapturedItem[]
  nextCursor: string | null
}

/** BAC-95 R-1: `GET /v1/items?limit=50`, plus `cursor` for the next page. */
export async function loadItems(idToken: string, cursor?: string): Promise<ItemPage> {
  const params = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE) })
  if (cursor !== undefined) params.set('cursor', cursor)
  try {
    const page = await apiRequest(idToken, `/items?${params}`, { guard: isItemPage })
    return { items: page.items, nextCursor: page.nextCursor ?? null }
  } catch (error) {
    // R-20: the messages loadItems had before BAC-59, unchanged.
    if (error instanceof ApiError) {
      if (error.code === 'NETWORK') throw new Error('Could not reach the API server. Is it running on localhost:8000?')
      if (error.status === 401) throw new Error('Your session has expired. Sign in again.')
      if (error.code === 'BAD_RESPONSE' && !error.notJson) throw new Error('The server returned an unexpected item list.')
    }
    throw new Error('Could not load captured items.')
  }
}

function isItemPage(value: unknown): value is { items: CapturedItem[]; nextCursor?: string | null } {
  if (typeof value !== 'object' || value === null) return false
  if (!('items' in value) || !Array.isArray(value.items) || !value.items.every(isCapturedItem)) return false
  return !('nextCursor' in value) || value.nextCursor === null || typeof value.nextCursor === 'string'
}

/** The fields every list row needs; shared with the search guard (BAC-60 R-12). */
export function isCapturedItem(item: unknown): item is CapturedItem {
  if (typeof item !== 'object' || item === null) return false
  return 'id' in item && typeof item.id === 'string'
    && 'title' in item && typeof item.title === 'string'
    && 'platform' in item && typeof item.platform === 'string'
    && 'sourceUrl' in item && typeof item.sourceUrl === 'string'
    && 'capturedAt' in item && typeof item.capturedAt === 'string'
}
