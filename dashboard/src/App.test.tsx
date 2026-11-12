import { act, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from './App'

const harness = vi.hoisted(() => ({
  listener: null as ((user: { email: string; getIdToken: () => Promise<string> } | null) => void) | null,
  loaders: [] as Array<(items: Array<{ id: string; title: string; platform: string; sourceUrl: string; capturedAt: string }>) => void>,
}))

vi.mock('./firebase', () => ({
  auth: {},
  firebaseConfigured: true,
  GoogleAuthProvider: class {},
  onAuthStateChanged: (_auth: unknown, listener: typeof harness.listener) => {
    harness.listener = listener
    return () => undefined
  },
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('./items', () => ({
  loadItems: () => new Promise((resolve) => harness.loaders.push(resolve)),
}))

test('isolates account changes and shows captured titles as text without unsafe links', async () => {
  const { container } = render(<App />)
  const user = (email: string) => ({ email, getIdToken: async () => email })

  act(() => harness.listener?.(user('first@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(1))
  act(() => harness.listener?.(user('second@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  const unsafeTitle = '<img src=x onerror=alert(1)>'
  act(() => harness.loaders[1]([{ id: 'two', title: unsafeTitle, platform: 'YOUTUBE', sourceUrl: 'javascript:alert(1)', capturedAt: '2026-11-08T12:00:00Z' }]))

  expect(await screen.findByText(unsafeTitle)).toBeTruthy()
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('a')).toBeNull()

  act(() => harness.loaders[0]([{ id: 'one', title: 'stale first-account item', platform: 'YOUTUBE', sourceUrl: 'https://example.test', capturedAt: '2026-11-08T11:00:00Z' }]))
  await waitFor(() => expect(screen.queryByText('stale first-account item')).toBeNull())
  expect(screen.getByText(unsafeTitle)).toBeTruthy()
})
