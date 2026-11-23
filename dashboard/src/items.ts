import { ApiError, apiRequest, messageFor } from './api'

export interface CapturedItem {
  id: string
  title: string
  platform: string
  sourceUrl: string
  capturedAt: string
}

export async function loadItems(idToken: string): Promise<CapturedItem[]> {
  try {
    const page = await apiRequest(idToken, '/items?limit=50', { guard: isItemPage })
    return page.items
  } catch (error) {
    if (error instanceof ApiError && error.code === 'BAD_RESPONSE' && !error.notJson) {
      throw new Error('The server returned an unexpected item list.')
    }
    throw new Error(messageFor(error, {
      network: 'Could not reach the API server. Is it running on localhost:8000?',
      fallback: 'Could not load captured items.',
    }))
  }
}

function isItemPage(value: unknown): value is { items: CapturedItem[] } {
  if (typeof value !== 'object' || value === null || !('items' in value) || !Array.isArray(value.items)) return false
  return value.items.every((item: unknown) => {
    if (typeof item !== 'object' || item === null) return false
    return 'id' in item && typeof item.id === 'string'
      && 'title' in item && typeof item.title === 'string'
      && 'platform' in item && typeof item.platform === 'string'
      && 'sourceUrl' in item && typeof item.sourceUrl === 'string'
      && 'capturedAt' in item && typeof item.capturedAt === 'string'
  })
}
