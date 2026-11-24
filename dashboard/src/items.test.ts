import { afterEach, expect, test, vi } from 'vitest'
import { loadItems } from './items'

afterEach(() => vi.unstubAllGlobals())

test('an HTML response instead of JSON surfaces a friendly message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })))
  await expect(loadItems('token')).rejects.toThrow('Could not load captured items.')
})

test('an unreachable server surfaces a friendly message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  await expect(loadItems('token')).rejects.toThrow('Could not reach the API server.')
})

test('a valid item page returns the items', async () => {
  const items = [{ id: 'i1', title: 't', platform: 'youtube', sourceUrl: 'https://x', capturedAt: '2026-11-12T00:00:00Z' }]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items })))
  await expect(loadItems('token')).resolves.toEqual(items)
})

test.each([422, 429, 500])('a %i keeps the "could not load" message (BAC-59 R-20)', async (status) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status, code: 'X' }), { status, headers: { 'Content-Type': 'application/problem+json' } })))
  await expect(loadItems('token')).rejects.toThrow('Could not load captured items.')
})
