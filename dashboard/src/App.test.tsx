import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { signOut } from './firebase'

type TestUser = { uid?: string; email: string; getIdToken: () => Promise<string> }

const harness = vi.hoisted(() => ({
  listener: null as ((user: TestUser | null) => void) | null,
  loaders: [] as Array<(items: Array<{ id: string; title: string; platform: string; sourceUrl: string; capturedAt: string }>) => void>,
  // Stands in for Firebase's `auth`: `currentUser` follows every auth change the test sends.
  auth: { currentUser: null as TestUser | null },
}))

vi.mock('./firebase', () => ({
  auth: harness.auth,
  firebaseConfigured: true,
  GoogleAuthProvider: class {},
  onAuthStateChanged: (_auth: unknown, listener: (user: TestUser | null) => void) => {
    harness.listener = (user) => {
      harness.auth.currentUser = user
      listener(user)
    }
    return () => undefined
  },
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('./items', () => ({
  loadItems: () => new Promise((resolve) => harness.loaders.push(resolve)),
}))

// The R-14/R-31 switches, all off unless a test turns one on.
const flags = vi.hoisted(() => ({ EXPORT_AVAILABLE: false, ACCOUNT_DELETE_AVAILABLE: false, ME_AVAILABLE: false }))
vi.mock('./features', () => flags)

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

// BAC-59: privacy view and per-row delete. `fetch` serves the privacy calls; `loadItems` stays mocked above.
type Pending = { method: string; url: string; resolve: (response: Response) => void }

function stubFetch() {
  const requests: Pending[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve) => requests.push({ method: init.method ?? 'GET', url, resolve }))))
  return requests
}

const settings = (excludedSites: string[]) => ({ trackingPaused: false, excludedSites, archiveGeneration: 1, updatedAt: '2026-11-20T10:00:00Z' })
const account = (email: string) => ({ uid: email, email, getIdToken: async () => `token-${email}` })

async function signInWithItems(email: string, items: Array<{ id: string; title: string }>, user: TestUser = account(email)) {
  const before = harness.loaders.length
  act(() => harness.listener?.(user))
  await waitFor(() => expect(harness.loaders).toHaveLength(before + 1))
  act(() => harness.loaders[before](items.map((item) => ({ ...item, platform: 'YOUTUBE', sourceUrl: 'https://example.test', capturedAt: '2026-11-08T12:00:00Z' }))))
}

afterEach(() => {
  cleanup()
  harness.loaders.length = 0
  Object.assign(flags, { EXPORT_AVAILABLE: false, ACCOUNT_DELETE_AVAILABLE: false, ME_AVAILABLE: false })
  vi.mocked(signOut).mockClear()
  vi.unstubAllGlobals()
})

const accepted = [
  ['202 with an empty body', () => new Response(null, { status: 202 })],
  ['202 with an odd body', () => new Response('not json', { status: 202 })],
  ['401 (already marked or deleted)', () => new Response(JSON.stringify({ code: 'UNAUTHENTICATED', status: 401 }), {
    status: 401, headers: { 'Content-Type': 'application/problem+json' },
  })],
] as const

test.each(accepted)('account deletion answered %s signs out once and the signed-out screen says so until the next sign-in', async (_name, answer) => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  const requests = stubFetch()
  render(<App />)
  await signInWithItems('gone@example.test', [{ id: 'a', title: 'Deleted account video' }])
  fireEvent.click(await screen.findByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  await act(async () => {
    requests[0].resolve(Response.json(settings(['deleted-account-site.test'])))
    requests[1].resolve(Response.json({ active: null }))
  })

  fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Type /), { target: { value: 'GONE@example.test' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete my account' }))
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(`${requests[2].method} ${requests[2].url}`).toBe('DELETE /v1/account')
  await act(async () => requests[2].resolve(answer()))
  await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1))

  act(() => harness.listener?.(null))
  expect((await screen.findByRole('status')).textContent).toBe('Your account was deleted.')
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/deleted-account-site|Deleted account video/)

  await signInWithItems('new@example.test', [])
  act(() => harness.listener?.(null))
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy()
  expect(screen.queryByText('Your account was deleted.')).toBeNull()
  expect(signOut).toHaveBeenCalledTimes(1)
})

test('Privacy switches views; an account switch returns to the library and drops the old settings', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithItems('first@example.test', [{ id: 'a', title: 'First account video' }])
  await screen.findByText('First account video')

  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['GET /v1/settings', 'GET /v1/consent']))
  expect(screen.queryByText('First account video')).toBeNull()
  await act(async () => {
    requests[0].resolve(Response.json(settings(['first-account-site.test'])))
    requests[1].resolve(Response.json({ active: null }))
  })
  await screen.findByText('first-account-site.test')

  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(screen.getByText('First account video')).toBeTruthy()
  expect(screen.queryByText('first-account-site.test')).toBeNull()

  // Open the privacy page again, then switch account before its settings arrive.
  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests).toHaveLength(4))
  await signInWithItems('second@example.test', [{ id: 'b', title: 'Second account video' }])
  await act(async () => {
    requests[2].resolve(Response.json(settings(['late-first-account-site.test'])))
    requests[3].resolve(Response.json({ active: null }))
  })

  expect(await screen.findByText('Second account video')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Captured items' })).toBeTruthy()
  expect(screen.queryByText('First account video')).toBeNull()
  expect(screen.queryByText(/first-account-site\.test/)).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests).toHaveLength(6))
  expect(screen.queryByText(/first-account-site\.test/)).toBeNull()
})

test('row delete shows the title as text, sends DELETE /v1/items/<id> and reloads the list', async () => {
  const requests = stubFetch()
  const unsafeTitle = '<img src=x onerror=alert(1)>'
  const { container } = render(<App />)
  await signInWithItems('me@example.test', [{ id: 'item-1', title: unsafeTitle }, { id: 'item-2', title: 'Kept' }])

  fireEvent.click(await screen.findByRole('button', { name: `Delete ${unsafeTitle}` }))
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toContain(unsafeTitle)
  expect(dialog.textContent).toMatch(/can't be undone/)
  expect(container.querySelector('img')).toBeNull()
  expect(requests).toHaveLength(0)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete item' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(`${requests[0].method} ${requests[0].url}`).toBe('DELETE /v1/items/item-1')
  expect(screen.getByText(unsafeTitle, { selector: 'h2' })).toBeTruthy()

  await act(async () => requests[0].resolve(new Response(null, { status: 204 })))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  act(() => harness.loaders[1]([{ id: 'item-2', title: 'Kept', platform: 'YOUTUBE', sourceUrl: 'https://example.test', capturedAt: '2026-11-08T12:00:00Z' }]))
  expect((await screen.findByRole('status')).textContent).toBe('Item deleted.')
  expect(screen.queryByText(unsafeTitle)).toBeNull()
  expect(screen.getByText('Kept')).toBeTruthy()
})

test('row delete answered 404 says the item was already deleted and reloads the list', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithItems('me@example.test', [{ id: 'gone', title: 'Already gone' }])

  fireEvent.click(await screen.findByRole('button', { name: 'Delete Already gone' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => requests[0].resolve(new Response(JSON.stringify({ title: 'DETAIL-MARKER', status: 404, code: 'NOT_FOUND' }), {
    status: 404, headers: { 'Content-Type': 'application/problem+json' },
  })))
  expect((await screen.findByRole('alert')).textContent).toBe('This item was already deleted.')
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  act(() => harness.loaders[1]([]))
  await screen.findByText('No captured items yet.')
  expect(document.body.textContent).not.toContain('DETAIL-MARKER')
})

/** Signs in, opens the privacy page and confirms the account deletion; returns the pending DELETE. */
async function startAccountDeletion(email: string) {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  const requests = stubFetch()
  render(<App />)
  await signInWithItems(email, [])
  fireEvent.click(await screen.findByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  await act(async () => {
    requests[0].resolve(Response.json(settings([])))
    requests[1].resolve(Response.json({ active: null }))
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Type /), { target: { value: email } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete my account' }))
  await waitFor(() => expect(requests).toHaveLength(3))
  return requests[2]
}

test('a 202 for account A that arrives after account B signed in does not sign B out', async () => {
  const pending = await startAccountDeletion('a@example.test')
  await signInWithItems('b@example.test', [{ id: 'b', title: 'B video' }])
  await act(async () => pending.resolve(new Response(null, { status: 202 })))
  expect(signOut).not.toHaveBeenCalled()
  expect(screen.getByText('B video')).toBeTruthy()
  expect(screen.queryByText('Your account was deleted.')).toBeNull()
})

test('a 202 that arrives after the privacy page closed still signs that account out', async () => {
  const pending = await startAccountDeletion('a@example.test')
  // Bypasses the dialog's inert backdrop on purpose: the page must not lose the result if it closes.
  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => pending.resolve(new Response(null, { status: 202 })))
  await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1))
  act(() => harness.listener?.(null))
  expect((await screen.findByRole('status')).textContent).toBe('Your account was deleted.')
})

test('the page behind an open dialog is inert, and focus returns to the opener when it closes', async () => {
  stubFetch()
  render(<App />)
  await signInWithItems('me@example.test', [{ id: 'x', title: 'A video' }])
  const opener = await screen.findByRole('button', { name: 'Delete A video' })
  opener.focus()
  fireEvent.click(opener)
  const dialog = screen.getByRole('dialog')
  expect(dialog.getAttribute('aria-describedby') && document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toMatch(/can't be undone/)
  expect(opener.closest('[inert]')).not.toBeNull()
  expect(dialog.closest('[inert]')).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(document.querySelector('[inert]')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

test('a deleted account\'s refresh (Firebase signs out, then rejects with user-token-expired) ends at "Your account was deleted."', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  const requests = stubFetch()
  // Like the Firebase SDK for a deleted user: the forced refresh signs out first, then rethrows.
  const deletedUser: TestUser = {
    uid: 'gone',
    email: 'gone@example.test',
    getIdToken: async (forceRefresh?: boolean) => {
      if (!forceRefresh) return 'token-gone'
      await Promise.resolve()
      act(() => harness.listener?.(null))
      throw Object.assign(new Error('Firebase: Error (auth/user-token-expired).'), { code: 'auth/user-token-expired' })
    },
  }
  render(<App />)
  await signInWithItems('gone@example.test', [{ id: 'a', title: 'Gone account video' }], deletedUser)
  fireEvent.click(await screen.findByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  await act(async () => {
    requests[0].resolve(Response.json(settings(['gone-account-site.test'])))
    requests[1].resolve(Response.json({ active: null }))
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Type /), { target: { value: 'gone@example.test' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete my account' }))

  await screen.findByRole('button', { name: 'Continue with Google' })
  expect((await screen.findByText('Your account was deleted.')).getAttribute('role')).toBe('status')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(signOut).not.toHaveBeenCalled()
  expect(requests).toHaveLength(2)
  expect(document.body.textContent).not.toMatch(/gone-account-site|Gone account video/)
})

test('with no one signed in, a late deletion result still shows the notice without calling signOut', async () => {
  const pending = await startAccountDeletion('a@example.test')
  act(() => harness.listener?.(null))
  await act(async () => pending.resolve(new Response(null, { status: 202 })))
  expect((await screen.findByRole('status')).textContent).toBe('Your account was deleted.')
  expect(signOut).not.toHaveBeenCalled()
})
