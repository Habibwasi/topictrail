export interface CapturedItem {
  id: string
  title: string
  platform: string
  sourceUrl: string
  capturedAt: string
}

export async function loadItems(idToken: string): Promise<CapturedItem[]> {
  let response: Response
  try {
    response = await fetch('/v1/items?limit=50', {
      headers: { Authorization: `Bearer ${idToken}` },
    })
  } catch {
    throw new Error('Could not reach the API server. Is it running on localhost:8000?')
  }

  if (!response.ok) {
    throw new Error(response.status === 401 ? 'Your session has expired. Sign in again.' : 'Could not load captured items.')
  }

  const payload: unknown = await response.json().catch(() => { throw new Error('Could not load captured items.') })
  if (!isItemPage(payload)) throw new Error('The server returned an unexpected item list.')
  return payload.items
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
