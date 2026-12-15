import { ApiError, apiRequest } from './api'

export interface CapturedItem {
  id: string
  title: string
  platform: string
  sourceUrl: string
  capturedAt: string
}

/** The library shows only the latest page; a full page means there may be more (BAC-93 R-5). */
export const LIBRARY_PAGE_SIZE = 50

export async function loadItems(idToken: string): Promise<CapturedItem[]> {
  try {
    const page = await apiRequest(idToken, `/items?limit=${LIBRARY_PAGE_SIZE}`, { guard: isItemPage })
    return page.items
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

function isItemPage(value: unknown): value is { items: CapturedItem[] } {
  return typeof value === 'object' && value !== null && 'items' in value && Array.isArray(value.items) && value.items.every(isCapturedItem)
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
