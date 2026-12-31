import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { shortDate } from './groupByDay'
import { BACKUP_NOTE } from './PrivacyPage'
import { signOut } from './firebase'

type TestUser = { uid?: string; email: string; getIdToken: () => Promise<string> }

const harness = vi.hoisted(() => ({
  listener: null as ((user: TestUser | null) => void) | null,
  // Each list request; resolve it with the page's items and, for BAC-95, its next cursor.
  loaders: [] as Array<(items: Array<{ id: string; title: string; platform: string; sourceUrl: string; capturedAt: string }>, nextCursor?: string | null) => void>,
  failers: [] as Array<(error: Error) => void>,
  cursors: [] as Array<string | undefined>,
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

vi.mock('./items', async (importOriginal) => ({
  ...await importOriginal<typeof import('./items')>(),
  loadItems: (_token: string, cursor?: string) => new Promise((resolve, reject) => {
    harness.cursors.push(cursor)
    harness.failers.push(reject)
    harness.loaders.push((items, nextCursor = null) => resolve({ items, nextCursor }))
  }),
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
type Pending = { method: string; url: string; resolve: (response: Response) => void; reject: (error: unknown) => void }

function stubFetch() {
  const requests: Pending[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => requests.push({ method: init.method ?? 'GET', url, resolve, reject }))))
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
  // BAC-93 R-12: the stored view would carry into the next test.
  vi.unstubAllGlobals()
  localStorage.clear()
  harness.loaders.length = 0
  harness.failers.length = 0
  harness.cursors.length = 0
  Object.assign(flags, { EXPORT_AVAILABLE: false, ACCOUNT_DELETE_AVAILABLE: false, ME_AVAILABLE: false })
  vi.mocked(signOut).mockClear()
  vi.unstubAllGlobals()
})

const accepted = [
  ['202 with an empty body', () => new Response(null, { status: 202 })],
  ['202 with an odd body', () => new Response('not json', { status: 202 })],
  ['401 ACCOUNT_DELETED (already marked or deleted)', () => new Response(JSON.stringify({ code: 'ACCOUNT_DELETED', status: 401 }), {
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
  expect(screen.getByRole('heading', { name: 'Your library' })).toBeTruthy()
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

  fireEvent.click(await deleteMenuItem(`${unsafeTitle}`))
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toContain(unsafeTitle)
  expect(dialog.textContent).toMatch(/can't be undone/)
  expect(dialog.textContent).toContain(BACKUP_NOTE)
  expect(container.querySelector('img')).toBeNull()
  expect(requests).toHaveLength(0)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete item' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(`${requests[0].method} ${requests[0].url}`).toBe('DELETE /v1/items/item-1')
  // BAC-93 R-13: item titles are h3, under the day heading (h2).
  expect(screen.getByText(unsafeTitle, { selector: 'h3' })).toBeTruthy()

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

  fireEvent.click(await deleteMenuItem('Already gone'))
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
  // BAC-93 R-10: Delete is in the More menu; the menu returns focus to its trigger, so the dialog does too.
  const opener = await screen.findByRole('button', { name: 'More actions for A video' })
  fireEvent.click(await deleteMenuItem('A video'))
  expect(document.activeElement).not.toBe(opener)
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

// BAC-60: search. Search requests go through the `fetch` stub; list reloads stay on the mocked `loadItems`.
const row = (id: string, title: string, snippet?: string) => ({
  id, title, platform: 'YOUTUBE', sourceUrl: 'https://example.test', capturedAt: '2026-11-08T12:00:00Z', score: 0.4242,
  ...(snippet === undefined ? {} : { matchedChunk: { position: 0, textOrigin: 'TITLE', snippet } }),
})
const page = (items: unknown[], nextCursor: string | null = null) => Response.json({ items, nextCursor })
const problemResponse = (status: number, code: string) => new Response(
  JSON.stringify({ type: 'about:blank', title: 'TITLE-MARKER', status, code, detail: 'DETAIL-MARKER' }),
  { status, headers: { 'Content-Type': 'application/problem+json' } },
)
const field = () => screen.getByRole('searchbox', { name: 'Search your library' })
const searchButton = () => screen.getByRole('button', { name: 'Search' })
const isSearch = (request: Pending) => request.url.includes('q=')
const queryOf = (request: Pending) => new URL(request.url, 'https://dashboard.test').searchParams
const answer = (request: Pending, response: Response) => act(async () => request.resolve(response))

/** Types the text and presses Enter (a form submit). */
/** BAC-93 R-10: Delete sits in the item's More menu; open it and return the menu item. */
async function deleteMenuItem(title: string) {
  fireEvent.click(await screen.findByRole('button', { name: `More actions for ${title}` }))
  return screen.getByRole('menuitem', { name: `Delete ${title}` })
}

/** BAC-93 R-6: the mode is a group of radios named "Search mode". */
function chooseMode(label: 'Semantic' | 'Keyword' | 'Hybrid') {
  fireEvent.click(within(screen.getByRole('group', { name: 'Search mode' })).getByRole('radio', { name: label }))
}

function modeChecked(label: 'Semantic' | 'Keyword' | 'Hybrid'): boolean {
  return (within(screen.getByRole('group', { name: 'Search mode' })).getByRole('radio', { name: label }) as HTMLInputElement).checked
}

function submitSearch(text: string) {
  fireEvent.change(field(), { target: { value: text } })
  fireEvent.submit(field().closest('form')!)
}

/** Signs in and waits until the list answer is on screen. */
async function signedIn(email: string, items: Array<{ id: string; title: string }>) {
  await signInWithItems(email, items)
  await screen.findByText(items[0]?.title ?? 'No captured items yet.')
}

async function nextRequest(requests: Pending[], count: number) {
  await waitFor(() => expect(requests).toHaveLength(count))
  return requests[count - 1]
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('R-1: labelled search field, typing sends nothing, Enter or Search sends one request, URL unchanged, Clear only while a search is shown', async () => {
  const requests = stubFetch()
  const href = window.location.href
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])

  const input = field() as HTMLInputElement
  expect(input.type).toBe('search')
  expect(input.maxLength).toBe(500)
  expect(input.getAttribute('autocomplete')).toBe('off')
  expect(searchButton()).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()

  fireEvent.change(input, { target: { value: 'climate' } })
  await act(async () => undefined)
  expect(requests).toHaveLength(0)

  fireEvent.submit(input.closest('form')!)
  const first = await nextRequest(requests, 1)
  expect(isSearch(first)).toBe(true)
  await answer(first, page([row('r1', 'Result one')]))
  expect(await screen.findByText('Result one')).toBeTruthy()
  expect(window.location.href).toBe(href)
  expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy()

  fireEvent.click(searchButton())
  await nextRequest(requests, 2)
  expect(requests).toHaveLength(2)
  expect(window.location.href).toBe(href)
})

test('R-2: the text is trimmed; a blank submit sends no search and returns to the list', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])

  submitSearch('  climate  ')
  const request = await nextRequest(requests, 1)
  expect(queryOf(request).get('q')).toBe('climate')
  await answer(request, page([row('r1', 'Result one')]))
  await screen.findByText('Result one')

  submitSearch('   ')
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  expect(requests).toHaveLength(1)
  expect(screen.queryByText('Result one')).toBeNull()
  expect(screen.queryByRole('heading', { name: /Results for/ })).toBeNull()
  expect(screen.getByText('Listed video')).toBeTruthy()
})

test('R-4: results keep server order, show snippet and heading as text, never the score', async () => {
  const requests = stubFetch()
  const unsafe = '<img src=x onerror=alert(1)>'
  const { container } = render(<App />)
  await signedIn('me@example.test', [])

  submitSearch(unsafe)
  await answer(await nextRequest(requests, 1), page([row('z', `Zeta ${unsafe}`, `snippet ${unsafe}`), row('a', 'Alpha', 'alpha snippet'), row('m', 'Mu')]))

  expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe(`Results for “${unsafe}”`)
  const titles = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
  expect(titles).toEqual([`Zeta ${unsafe}`, 'Alpha', 'Mu'])
  expect(screen.getByRole('status').textContent).toBe('3 results shown.')
  expect(screen.getByText(`snippet ${unsafe}`)).toBeTruthy()
  expect(screen.getByText('alpha snippet')).toBeTruthy()
  expect(container.querySelector('img')).toBeNull()
  expect(document.body.textContent).not.toContain('0.4242')
  expect(container.querySelectorAll('.snippet')).toHaveLength(2)
})

test('R-5: while pending, "Searching…", Search disabled, earlier results busy; slow hint after 1 s', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
  const requests = stubFetch()
  const { container } = render(<App />)
  await signedIn('me@example.test', [])

  submitSearch('first')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Earlier result')]))
  await screen.findByText('Earlier result')

  submitSearch('second')
  const pending = await nextRequest(requests, 2)
  expect(screen.getByRole('status').textContent).toBe('Searching…')
  expect((searchButton() as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('Earlier result')).toBeTruthy()
  expect(container.querySelector('.items')?.getAttribute('aria-busy')).toBe('true')

  act(() => { vi.advanceTimersByTime(1000) })
  expect(screen.getByRole('status').textContent).toBe('Searching… the first search can take a few seconds.')

  await answer(pending, page([row('r2', 'Later result')]))
  await screen.findByText('Later result')
  expect(screen.getByRole('status').textContent).toBe('1 result shown.')
  expect((searchButton() as HTMLButtonElement).disabled).toBe(false)
  expect(container.querySelector('.items')?.hasAttribute('aria-busy')).toBe(false)
})

test.each([
  ['Clear', () => fireEvent.click(screen.getByRole('button', { name: 'Clear' }))],
  ['the Privacy button', () => fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))],
])('R-5, R-6: a search superseded by %s ends busy and its late answer is dropped', async (_name, supersede) => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])

  submitSearch('first')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Shown result')]))
  await screen.findByText('Shown result')
  submitSearch('second')
  const pending = await nextRequest(requests, 2)
  expect(screen.getByRole('status').textContent).toBe('Searching…')

  supersede()
  const backToLibrary = screen.queryByRole('button', { name: 'Library' })
  if (backToLibrary) fireEvent.click(backToLibrary)
  expect(screen.queryByText(/Searching/)).toBeNull()
  expect((searchButton() as HTMLButtonElement).disabled).toBe(false)

  await answer(pending, page([row('late', 'Late result')]))
  expect(screen.queryByText('Late result')).toBeNull()
  expect(screen.queryByText('Shown result')).toBeNull()
  expect(screen.getByText('Listed video')).toBeTruthy()
})

test('R-6: only the latest search applies; answers after Clear or an account switch are dropped', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('first@example.test', [{ id: 'a', title: 'Listed video' }])

  submitSearch('A')
  const searchA = await nextRequest(requests, 1)
  submitSearch('B')
  const searchB = await nextRequest(requests, 2)
  await answer(searchB, page([row('b', 'Result B')]))
  await answer(searchA, page([row('a1', 'Result A')]))
  expect(screen.getByText('Result B')).toBeTruthy()
  expect(screen.queryByText('Result A')).toBeNull()

  submitSearch('C')
  const searchC = await nextRequest(requests, 3)
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  await answer(searchC, page([row('c', 'Result C')]))
  expect(screen.queryByText('Result C')).toBeNull()

  submitSearch('D')
  const searchD = await nextRequest(requests, 4)
  await signedIn('second@example.test', [{ id: 's', title: 'Second account video' }])
  await answer(searchD, page([row('d', 'Result D')]))
  expect(screen.queryByText('Result D')).toBeNull()
  expect(screen.getByText('Second account video')).toBeTruthy()
})

test('R-7: an empty search says items may not be searchable yet; an empty list says no items yet', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])
  expect(screen.getByText('No captured items yet.')).toBeTruthy()

  submitSearch('nothing')
  await answer(await nextRequest(requests, 1), page([]))
  expect(await screen.findByText('No matching items. Recently captured items may not be searchable yet.')).toBeTruthy()
  expect(screen.queryByText('No captured items yet.')).toBeNull()
})

test('BAC-99 R-7: an empty keyword search says no item contains the words; semantic keeps R-7', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  chooseMode('Keyword')
  submitSearch('perceptrons')
  await answer(await nextRequest(requests, 1), page([]))
  expect(
    await screen.findByText('No item contains these words. Try other words, or Semantic search to search by meaning.'),
  ).toBeTruthy()
  expect(screen.queryByText('No matching items. Recently captured items may not be searchable yet.')).toBeNull()

  chooseMode('Semantic')
  submitSearch('perceptrons')
  await answer(await nextRequest(requests, 2), page([]))
  expect(await screen.findByText('No matching items. Recently captured items may not be searchable yet.')).toBeTruthy()
})

test('R-8: the search text never reaches the URL, history, storage, cookies or the console', async () => {
  const marker = 'QUERY-MARKER-7731'
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
  const requests = stubFetch()
  const pushState = vi.spyOn(window.history, 'pushState')
  const replaceState = vi.spyOn(window.history, 'replaceState')
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])

  const check = () => {
    expect(window.location.href).not.toContain(marker)
    expect(window.location.search).not.toContain(marker)
    expect(window.location.hash).not.toContain(marker)
    expect(JSON.stringify(window.history.state) ?? '').not.toContain(marker)
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(JSON.stringify({ ...localStorage })).not.toContain(marker)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(marker)
    expect(document.cookie).not.toContain(marker)
    const logged = spies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')
    expect(logged).not.toContain(marker)
  }

  submitSearch(marker)
  await answer(await nextRequest(requests, 1), page([row('r', 'Result')]))
  await screen.findByText('Result')
  check()

  submitSearch(`${marker} again`)
  await answer(await nextRequest(requests, 2), problemResponse(500, 'INTERNAL'))
  await screen.findByText('Something went wrong. Try again.')
  check()

  submitSearch(`${marker} 422`)
  await answer(await nextRequest(requests, 3), problemResponse(422, 'VALIDATION_FAILED'))
  await screen.findByText('Search text must be 1 to 500 characters.')
  check()

  submitSearch(`${marker} network`)
  const offline = await nextRequest(requests, 4)
  await act(async () => offline.reject(new TypeError('Failed to fetch')))
  await screen.findByText('Could not reach the API server.')
  check()

  submitSearch(`${marker} unavailable`)
  await answer(await nextRequest(requests, 5), problemResponse(503, 'UNAVAILABLE'))
  await screen.findByText('Search isn\'t available right now. Your items are still listed.')
  check()

  // A shown search and an unsent draft are both gone after sign-out.
  submitSearch(`${marker} shown`)
  await answer(await nextRequest(requests, 6), page([row('s', 'Shown result')]))
  await screen.findByText('Shown result')
  expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(marker)
  fireEvent.change(field(), { target: { value: `${marker} draft` } })
  act(() => harness.listener?.(null))
  expect(document.body.textContent).not.toContain(marker)
  expect(screen.queryByText('Shown result')).toBeNull()
  check()
})

test('R-8: an unsent draft and a shown search are gone after a direct account switch', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('first@example.test', [])
  submitSearch('shown search')
  await answer(await nextRequest(requests, 1), page([row('r', 'First account result')]))
  await screen.findByText('First account result')
  fireEvent.change(field(), { target: { value: 'unsent draft' } })

  await signedIn('second@example.test', [])
  expect((field() as HTMLInputElement).value).toBe('')
  expect(screen.queryByText('First account result')).toBeNull()
  expect(document.body.textContent).not.toContain('shown search')
})

test('BAC-65 Decision 2: the chosen mode is sent, Load more keeps the first page\'s mode, a mode change alone does not search', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  expect(modeChecked('Semantic')).toBe(true)
  chooseMode('Keyword')
  submitSearch('climate')
  const first = await nextRequest(requests, 1)
  expect(first.url).toBe('/v1/items?q=climate&mode=KEYWORD&limit=25')
  await answer(first, page([row('a', 'Item A')], 'cursor-2'))
  await screen.findByText('Item A')

  chooseMode('Hybrid')
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  const second = await nextRequest(requests, 2)
  expect(second.url).toBe('/v1/items?q=climate&mode=KEYWORD&limit=25&cursor=cursor-2')
  await answer(second, page([row('b', 'Item B')]))
  await screen.findByText('Item B')
  expect(requests).toHaveLength(2)

  submitSearch('climate')
  expect((await nextRequest(requests, 3)).url).toBe('/v1/items?q=climate&mode=HYBRID&limit=25')
})

test('BAC-65 Decision 2: a delete re-runs the search in its own mode; an account change resets the mode', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  chooseMode('Hybrid')
  submitSearch('climate')
  await answer(await nextRequest(requests, 1), page([row('gone', 'Doomed'), row('other', 'Other result')]))
  chooseMode('Keyword')
  fireEvent.click(await deleteMenuItem('Doomed'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 2), new Response(null, { status: 204 }))
  expect((await nextRequest(requests, 3)).url).toBe('/v1/items?q=climate&mode=HYBRID&limit=25')

  await signedIn('second@example.test', [])
  expect(modeChecked('Semantic')).toBe(true)
})

test('BAC-65 Decision 2: a 422 says "too many items" only in KEYWORD and HYBRID; in SEMANTIC it is the text-length message', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  chooseMode('Keyword')
  submitSearch('climate')
  await answer(await nextRequest(requests, 1), problemResponse(422, 'VALIDATION_FAILED'))
  expect((await screen.findByRole('alert')).textContent).toBe('Too many items for Hybrid or Keyword search. Choose Semantic.')

  chooseMode('Semantic')
  submitSearch('climate')
  await answer(await nextRequest(requests, 2), problemResponse(422, 'VALIDATION_FAILED'))
  await screen.findByText('Search text must be 1 to 500 characters.')
})

test('R-9: Load more appends the next page without duplicates; a 422 keeps page 1', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  submitSearch('climate')
  await answer(await nextRequest(requests, 1), page([row('a', 'Item A'), row('b', 'Item B')], 'cursor-2'))
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  const second = await nextRequest(requests, 2)
  expect(second.url).toBe('/v1/items?q=climate&mode=SEMANTIC&limit=25&cursor=cursor-2')
  await answer(second, page([row('b', 'Item B'), row('c', 'Item C')], 'cursor-3'))
  await screen.findByText('Item C')
  expect(screen.getAllByText('Item B')).toHaveLength(1)
  expect(screen.getAllByRole('listitem').map((item) => item.querySelector('h3')?.textContent)).toEqual(['Item A', 'Item B', 'Item C'])

  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  await answer(await nextRequest(requests, 3), problemResponse(422, 'VALIDATION_FAILED'))
  expect((await screen.findByRole('alert')).textContent).toBe('Search again to see more results.')
  expect(screen.getAllByRole('listitem')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()

  submitSearch('last page')
  await answer(await nextRequest(requests, 4), page([row('z', 'Only item')], null))
  await screen.findByText('Only item')
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
})

test('R-10: delete in results re-runs the search; Clear reloads the list; Privacy and back shows the list', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'gone', title: 'Doomed' }, { id: 'kept', title: 'Listed only' }])

  submitSearch('climate')
  await answer(await nextRequest(requests, 1), page([row('gone', 'Doomed'), row('other', 'Other result')]))
  fireEvent.click(await deleteMenuItem('Doomed'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  const deleteRequest = await nextRequest(requests, 2)
  expect(`${deleteRequest.method} ${deleteRequest.url}`).toBe('DELETE /v1/items/gone')
  await answer(deleteRequest, new Response(null, { status: 204 }))
  const rerun = await nextRequest(requests, 3)
  expect(rerun.url).toBe('/v1/items?q=climate&mode=SEMANTIC&limit=25')
  expect(harness.loaders).toHaveLength(1)
  await answer(rerun, page([row('other', 'Other result')]))
  expect(screen.queryByText('Doomed')).toBeNull()
  expect(screen.getByText('Other result')).toBeTruthy()

  // Privacy ends the search without a reload; the deleted item is not shown again.
  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(screen.getByText('Listed only')).toBeTruthy()
  expect(screen.queryByText('Other result')).toBeNull()
  expect(screen.queryByText('Doomed')).toBeNull()
  expect(harness.loaders).toHaveLength(1)

  submitSearch('climate')
  await waitFor(() => expect(requests.filter(isSearch)).toHaveLength(3))
  await answer(requests.filter(isSearch)[2], page([row('other', 'Other result')]))
  fireEvent.click(await screen.findByRole('button', { name: 'Clear' }))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  expect(screen.queryByText('Other result')).toBeNull()
})

test.each([
  ['503 UNAVAILABLE', () => problemResponse(503, 'UNAVAILABLE'), 'Search isn\'t available right now. Your items are still listed.'],
  ['503 without a problem body', () => new Response('<html>TITLE-MARKER</html>', { status: 503, headers: { 'Content-Type': 'text/html' } }), 'Search isn\'t available right now. Your items are still listed.'],
  ['500 problem', () => problemResponse(500, 'INTERNAL'), 'Something went wrong. Try again.'],
  ['502 without a problem body', () => new Response('<html>TITLE-MARKER</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }), 'Something went wrong. Try again.'],
  ['422 in the default SEMANTIC', () => problemResponse(422, 'VALIDATION_FAILED'), 'Search text must be 1 to 500 characters.'],
  ['401', () => problemResponse(401, 'UNAUTHENTICATED'), 'Your session has expired. Sign in again.'],
  ['429', () => problemResponse(429, 'RATE_LIMITED'), 'Too many requests. Try again in a minute.'],
  ['network failure', null, 'Could not reach the API server.'],
  ['a response failing the guard', () => Response.json({ items: [{ id: 'x' }] }), 'The server returned an unexpected result.'],
])('R-11, R-12: %s shows a fixed message and keeps the list', async (_name, response, expected) => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])

  submitSearch('climate')
  const request = await nextRequest(requests, 1)
  if (response) await answer(request, response())
  else await act(async () => request.reject(new TypeError('Failed to fetch')))

  expect((await screen.findByRole('alert')).textContent).toBe(expected)
  expect(screen.getByText('Listed video')).toBeTruthy()
  expect(document.body.textContent).not.toContain('TITLE-MARKER')
  expect(document.body.textContent).not.toContain('DETAIL-MARKER')
  if (expected.startsWith('Search isn')) {
    await waitFor(() => expect(harness.loaders).toHaveLength(2))
    expect(screen.queryByRole('heading', { name: /Results for/ })).toBeNull()
    // The message outlives the list reload it triggered.
    act(() => harness.loaders[1]([row('a', 'Listed video')]))
    await screen.findByText('Listed video')
    expect(screen.getByRole('alert').textContent).toBe(expected)
  } else {
    expect(harness.loaders).toHaveLength(1)
  }
})

test('R-5, R-6, R-10: a delete confirmed while the first search is pending re-runs that search, and the form ends busy', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }, { id: 'b', title: 'Other video' }])

  fireEvent.click(await deleteMenuItem('Listed video'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  const deleteRequest = await nextRequest(requests, 1)
  submitSearch('climate')
  const firstSearch = await nextRequest(requests, 2)
  expect(isSearch(firstSearch)).toBe(true)

  await answer(deleteRequest, new Response(null, { status: 204 }))
  const rerun = await nextRequest(requests, 3)
  expect(rerun.url).toBe('/v1/items?q=climate&mode=SEMANTIC&limit=25')
  expect(harness.loaders).toHaveLength(1)

  await answer(firstSearch, page([row('a', 'Listed video')]))
  await answer(rerun, page([row('b', 'Other video')]))
  expect(await screen.findByText('1 result shown.')).toBeTruthy()
  expect(screen.queryByText(/Searching/)).toBeNull()
  expect((searchButton() as HTMLButtonElement).disabled).toBe(false)
  expect(screen.queryByText('Listed video')).toBeNull()
})

test('R-10: a delete confirmed while a newer search is pending re-runs the newer search', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  submitSearch('first')
  await answer(await nextRequest(requests, 1), page([row('a', 'First result')]))
  fireEvent.click(await deleteMenuItem('First result'))
  submitSearch('second')
  await nextRequest(requests, 2)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 3), new Response(null, { status: 204 }))

  const rerun = await nextRequest(requests, 4)
  expect(queryOf(rerun).get('q')).toBe('second')
  await answer(rerun, page([row('b', 'Second result')]))
  expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('Results for “second”')
  expect(screen.getByText('Second result')).toBeTruthy()
})

test('R-6, R-7: a search that fails before the first list answer reloads the list instead of showing an empty archive', async () => {
  const requests = stubFetch()
  render(<App />)
  act(() => harness.listener?.(account('me@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(1))

  submitSearch('climate')
  await answer(await nextRequest(requests, 1), problemResponse(500, 'INTERNAL'))
  expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  expect(screen.queryByText('No captured items yet.')).toBeNull()
  expect(screen.getByText('Loading your items…')).toBeTruthy()

  // The first list answer was superseded by the search and is dropped; the reload is applied.
  act(() => harness.loaders[0]([row('old', 'Dropped answer')]))
  act(() => harness.loaders[1]([row('a', 'Listed video')]))
  expect(await screen.findByText('Listed video')).toBeTruthy()
  expect(screen.queryByText('Dropped answer')).toBeNull()
  expect(screen.queryByText('Loading your items…')).toBeNull()
})

test('Clear keeps keyboard focus in the search field', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])
  submitSearch('climate')
  await answer(await nextRequest(requests, 1), page([row('r', 'Result')]))
  const clear = await screen.findByRole('button', { name: 'Clear' })
  clear.focus()
  fireEvent.click(clear)
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
  expect(document.activeElement).toBe(field())
})

test('R-6: a search that supersedes the list reload after a delete reloads the list when it fails', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'gone', title: 'Doomed' }, { id: 'kept', title: 'Kept video' }])

  fireEvent.click(await deleteMenuItem('Doomed'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))

  submitSearch('climate')
  await answer(await nextRequest(requests, 2), problemResponse(500, 'INTERNAL'))
  await waitFor(() => expect(harness.loaders).toHaveLength(3))
  act(() => harness.loaders[1]([row('gone', 'Doomed'), row('kept', 'Kept video')]))
  act(() => harness.loaders[2]([row('kept', 'Kept video')]))
  await waitFor(() => expect(screen.queryByText('Doomed')).toBeNull())
  expect(screen.getByText('Kept video')).toBeTruthy()
})

test('R-6: after a search supersedes the list reload that follows a delete, opening Privacy reloads the list', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'gone', title: 'Doomed' }, { id: 'kept', title: 'Kept video' }])

  fireEvent.click(await deleteMenuItem('Doomed'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))

  submitSearch('climate')
  await answer(await nextRequest(requests, 2), page([row('kept', 'Kept video')]))
  await screen.findByText('1 result shown.')
  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  await waitFor(() => expect(harness.loaders).toHaveLength(3))
})

test('a delete in search view announces the row status and the search status in one status region', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])

  submitSearch('climate')
  await answer(await nextRequest(requests, 1), page([row('gone', 'Doomed'), row('other', 'Other result')]))
  fireEvent.click(await deleteMenuItem('Doomed'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 2), new Response(null, { status: 204 }))
  await answer(await nextRequest(requests, 3), page([row('other', 'Other result')]))
  await screen.findByText('1 result shown.')
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('status').textContent).toBe('Item deleted. 1 result shown.')
})

// BAC-61: the Topics view through the whole App. Requests are answered by URL, at once, unless a test holds one.
type Route = (url: string, method: string) => Response | Promise<Response>

function routeFetch(route: Route) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => Promise.resolve(route(url, init.method ?? 'GET')))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const fetchCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([url, init]) => ({ url: url as string, method: (init as RequestInit | undefined)?.method ?? 'GET', cache: (init as RequestInit | undefined)?.cache }))

/** A response the test releases later; safe to release before the request is made. */
function deferred() {
  let release: (response: Response) => void = () => undefined
  const promise = new Promise<Response>((resolve) => { release = resolve })
  return { promise, release: (response: Response) => act(async () => release(response)) }
}

const topicRow = (name: string | null, extra: object = {}) => ({ id: 't1', name, itemCount: 2, isStale: false, hasSummary: true, updatedAt: '2026-11-28T10:00:00Z', ...extra })
const summaryBody = (text: string, extra: object = {}) => ({
  overview: `Overview ${text}`,
  sections: [{ heading: `Heading ${text}`, body: `Body ${text}` }],
  sources: [{ contentItemId: 'i1', title: `Source ${text}`, sourceUrl: 'https://example.test/s' }],
  generatedAt: '2026-11-28T10:00:00Z',
  isStale: false,
  ...extra,
})

test('R-1: the Topics button opens the view and asks for /v1/topics each time; Library returns; a shown search ends', async () => {
  const fetchMock = routeFetch((url) => {
    if (url.includes('q=')) return page([row('r1', 'Search result')])
    return Response.json({ topics: [topicRow('Rust')] })
  })
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])
  submitSearch('climate')
  await screen.findByText('Search result')

  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Your topics' })).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Open topic Rust' })).toBeTruthy()
  expect(fetchCalls(fetchMock).filter((call) => call.url === '/v1/topics')).toHaveLength(1)
  expect(screen.queryByText('Search result')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Your library' })).toBeTruthy()
  expect(screen.getByText('Listed video')).toBeTruthy()
  expect(screen.queryByText('Search result')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  await screen.findByRole('button', { name: 'Open topic Rust' })
  expect(fetchCalls(fetchMock).filter((call) => call.url === '/v1/topics')).toHaveLength(2)
})

test('R-4, R-15, R-16: an account switch on a topic page returns to the library and shows nothing from the first account', async () => {
  routeFetch((url) => {
    if (url === '/v1/topics') return Response.json({ topics: [topicRow('FIRST-TOPIC')] })
    if (url.startsWith('/v1/items?topicId')) return page([row('i1', 'FIRST-ITEM')])
    return Response.json(summaryBody('FIRST-SUMMARY'))
  })
  render(<App />)
  await signedIn('first@example.test', [])
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Open topic FIRST-TOPIC' }))
  await screen.findByText('FIRST-ITEM')
  await screen.findByText('Overview FIRST-SUMMARY')

  await signedIn('second@example.test', [])
  expect(screen.getByRole('heading', { level: 1, name: 'Your library' })).toBeTruthy()
  expect(document.body.textContent).not.toContain('FIRST-')
})

test('R-15: topic names, item titles and summary text never reach the URL, history, storage, cookies or the console; requests are no-store', async () => {
  const marker = 'TOPIC-MARKER-5512'
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
  const pushState = vi.spyOn(window.history, 'pushState')
  const replaceState = vi.spyOn(window.history, 'replaceState')
  let postAnswer: () => Response = () => problemResponse(429, 'RATE_LIMITED')
  const fetchMock = routeFetch((url, method) => {
    if (url === '/v1/topics') return Response.json({ topics: [topicRow(`${marker} name`)] })
    if (url.startsWith('/v1/items?topicId')) return page([row('i1', `${marker} item`)])
    if (url.endsWith('/summary/expand')) return Response.json(summaryBody(`${marker} long`))
    if (method === 'POST') return postAnswer()
    return Response.json(summaryBody(`${marker} short`, { sources: [{ contentItemId: 'i1', title: `${marker} source`, sourceUrl: 'https://example.test/s' }] }))
  })
  render(<App />)
  await signedIn('me@example.test', [])

  const check = () => {
    expect(window.location.href).not.toContain(marker)
    expect(window.location.search).not.toContain(marker)
    expect(window.location.hash).not.toContain(marker)
    expect(JSON.stringify(window.history.state) ?? '').not.toContain(marker)
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(JSON.stringify({ ...localStorage })).not.toContain(marker)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(marker)
    expect(document.cookie).not.toContain(marker)
    const logged = spies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')
    expect(logged).not.toContain(marker)
  }

  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  fireEvent.click(await screen.findByRole('button', { name: `Open topic ${marker} name` }))
  await screen.findByText(`${marker} item`)
  await screen.findByText(`Overview ${marker} short`)
  check()

  fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
  await screen.findByText(`Body ${marker} long`)
  check()
  fireEvent.click(screen.getByRole('button', { name: 'Show short version' }))

  fireEvent.click(screen.getByRole('button', { name: 'Refresh summary' }))
  await screen.findByText('Too many requests. Try again in a minute.')
  check()

  postAnswer = () => new Response(null, { status: 202 })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh summary' }))
  await screen.findByText(/^Generating the summary/)
  check()

  act(() => harness.listener?.(null))
  expect(document.body.textContent).not.toContain(marker)
  check()

  const topicCalls = fetchCalls(fetchMock).filter((call) => call.url.startsWith('/v1/items?topicId') || call.url.includes('/summary'))
  expect(topicCalls.length).toBeGreaterThanOrEqual(5)
  for (const call of topicCalls) expect(call.cache).toBe('no-store')
  expect(fetchCalls(fetchMock).filter((call) => call.url.endsWith('/summary/expand'))).toHaveLength(1)
})

test('R-17: heading levels, role=status while loading and generating, role=alert for errors', async () => {
  const topics = deferred()
  routeFetch((url, method) => {
    if (url === '/v1/topics') return topics.promise
    if (url.startsWith('/v1/items?topicId')) return page([row('i1', 'Topic item')])
    if (method === 'POST') return new Response(null, { status: 202 })
    return Response.json(summaryBody('A'))
  })
  render(<App />)
  await signedIn('me@example.test', [])
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect(screen.getByRole('status').textContent).toBe('Loading your topics…')
  await topics.release(Response.json({ topics: [topicRow('Rust')] }))
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Rust' }))
  await screen.findByText('Overview A')

  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 2, name: 'Rust' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 3, name: 'Heading A' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 3, name: 'Items in this topic' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 4, name: 'Topic item' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh summary' }))
  expect((await screen.findByText(/^Generating the summary/)).getAttribute('role')).toBe('status')

  act(() => harness.listener?.(null))
  routeFetch(() => problemResponse(503, 'UNAVAILABLE'))
  await signedIn('other@example.test', [])
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Topics aren\'t available right now.')
})

test('R-17: row buttons read "Open topic <name>"; the lists and the summary region carry aria-busy while loading, not after', async () => {
  const topics = deferred()
  const items = deferred()
  const summary = deferred()
  routeFetch((url) => {
    if (url === '/v1/topics') return topics.promise
    if (url.startsWith('/v1/items?topicId')) return items.promise
    return summary.promise
  })
  render(<App />)
  await signedIn('me@example.test', [])
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect(document.querySelector('ul.topics')?.getAttribute('aria-busy')).toBe('true')
  await topics.release(Response.json({ topics: [topicRow('Rust'), topicRow(null, { id: 't2' })] }))
  expect(document.querySelector('ul.topics')?.hasAttribute('aria-busy')).toBe(false)
  // BAC-93: scoped to the topic list, since the app bar's Account button also has a label.
  const topicList = document.querySelector<HTMLElement>('ul.topics')!
  expect(within(topicList).getAllByRole('button').map((button) => button.getAttribute('aria-label')).filter(Boolean)).toEqual(['Open topic Rust', 'Open topic Updating…'])

  fireEvent.click(screen.getByRole('button', { name: 'Open topic Rust' }))
  const itemsList = () => document.querySelector('.topic-page ul.items')
  const summaryRegion = () => screen.getByRole('region', { name: 'Summary' })
  await waitFor(() => expect(itemsList()?.getAttribute('aria-busy')).toBe('true'))
  expect(summaryRegion().getAttribute('aria-busy')).toBe('true')
  await items.release(page([row('i1', 'Topic item')]))
  await summary.release(Response.json(summaryBody('A')))
  expect(itemsList()?.hasAttribute('aria-busy')).toBe(false)
  expect(summaryRegion().hasAttribute('aria-busy')).toBe(false)
})

test('BAC-93 R-3: Library, Topics and Privacy are always shown; the current view has aria-current', async () => {
  stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])
  const current = () => ['Library', 'Topics', 'Privacy'].filter((name) => screen.getByRole('button', { name }).getAttribute('aria-current') === 'page')

  expect(current()).toEqual(['Library'])
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect(current()).toEqual(['Topics'])
  fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
  expect(current()).toEqual(['Privacy'])
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy settings' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(current()).toEqual(['Library'])
  expect(screen.getByRole('heading', { level: 1, name: 'Your library' })).toBeTruthy()
})

test('BAC-93 R-3: choosing the current view does nothing', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])
  submitSearch('kept')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Kept result')]))
  await screen.findByText('Kept result')

  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  expect(screen.getByText('Kept result')).toBeTruthy()
  expect(requests).toHaveLength(1)
})

test('BAC-93 R-4: the account menu shows the email and signs out', async () => {
  stubFetch()
  render(<App />)
  await signedIn('me@example.test', [{ id: 'a', title: 'Listed video' }])
  expect(screen.queryByText('me@example.test')).toBeNull()

  const avatar = screen.getByRole('button', { name: 'Account' })
  expect(avatar.textContent).toBe('M')
  fireEvent.click(avatar)
  expect(screen.getByText('me@example.test')).toBeTruthy()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
  expect(signOut).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('menu')).toBeNull()
})

test.each([
  [1, null, '1 link saved'],
  [3, null, '3 links saved'],
  [50, null, '50 links saved'],
  [50, 'c2', 'Your latest 50 links'],
])('BAC-93 R-5, BAC-95 R-7: %i loaded items with next cursor %s read "%s"', async (count, cursor, text) => {
  stubFetch()
  render(<App />)
  act(() => harness.listener?.(account('me@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(1))
  act(() => harness.loaders[0](Array.from({ length: count }, (_, index) => ({ id: `i${index}`, title: `Item ${index}`, platform: 'YOUTUBE', sourceUrl: 'https://example.test', capturedAt: '2026-11-08T12:00:00Z' })), cursor))
  expect(await screen.findByText(text)).toBeTruthy()
})

test('BAC-93 R-5: no count while the list is empty', async () => {
  stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])
  expect(screen.queryByText(/links? saved|Your latest/)).toBeNull()
})

test('BAC-93 R-6: the mode radios sit in a "Search mode" group; choosing one does not search', async () => {
  const requests = stubFetch()
  render(<App />)
  await signedIn('me@example.test', [])
  const group = screen.getByRole('group', { name: 'Search mode' })
  expect(within(group).getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual(['SEMANTIC', 'KEYWORD', 'HYBRID'])

  chooseMode('Hybrid')
  expect(modeChecked('Hybrid')).toBe(true)
  expect(modeChecked('Semantic')).toBe(false)
  expect(requests).toHaveLength(0)
  expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy()
  expect(screen.getByLabelText('Search your library')).toBeTruthy()
})

// BAC-93 PR 2: cards, day groups, filter chips, Copy link, skeletons.
type Row = { id: string; title: string; platform: string; sourceUrl: string; capturedAt: string }
const mixed: Row[] = [
  { id: 'v1', title: 'A video', platform: 'YOUTUBE', sourceUrl: 'https://www.youtube.com/watch?v=1', capturedAt: '2026-12-15T10:00:00Z' },
  { id: 'v2', title: 'Another video', platform: 'YOUTUBE', sourceUrl: 'https://www.youtube.com/watch?v=2', capturedAt: '2026-12-15T09:00:00Z' },
  { id: 'd1', title: 'An article', platform: 'WEB', sourceUrl: 'https://developer.mozilla.org/en-US/docs/Web', capturedAt: '2026-12-10T09:00:00Z' },
  { id: 'c1', title: 'A repo', platform: 'WEB', sourceUrl: 'https://github.com/vitejs/vite', capturedAt: '2026-12-10T08:00:00Z' },
]

async function signInWithRows(email: string, rows: Row[]) {
  const before = harness.loaders.length
  act(() => harness.listener?.(account(email)))
  await waitFor(() => expect(harness.loaders).toHaveLength(before + 1))
  act(() => harness.loaders[before](rows))
  if (rows[0]) await screen.findByText(rows[0].title)
}

const chip = (name: string | RegExp) => within(screen.getByRole('group', { name: 'Filter by kind' })).queryByRole('button', { name })

test('BAC-93 R-13: the library groups items under day h2 headings with item titles as h3', async () => {
  stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  const days = screen.getAllByRole('heading', { level: 2 })
  expect(days).toHaveLength(2)
  expect(within(days[0].closest('section')!).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['A video', 'Another video'])
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4)
})

test('BAC-93 R-10: a card has Open source for a web URL and a More menu with Open, Copy link and Delete', async () => {
  stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', [mixed[2], { ...mixed[3], id: 'bad', title: 'Unsafe link', sourceUrl: 'javascript:alert(1)' }])

  const links = screen.getAllByRole('link', { name: 'Open source' })
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')
  expect(links[0].getAttribute('target')).toBe('_blank')

  fireEvent.click(screen.getByRole('button', { name: 'More actions for An article' }))
  expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent)).toEqual(['Open in new tab', 'Copy link', 'Delete An article'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

  // A non-web URL gets no link and no copy, only Delete.
  fireEvent.click(screen.getByRole('button', { name: 'More actions for Unsafe link' }))
  expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent)).toEqual(['Delete Unsafe link'])
})

test('BAC-93 R-10: Copy link copies the URL and says so; a refused clipboard says it could not', async () => {
  stubFetch()
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  render(<App />)
  await signInWithRows('me@example.test', [mixed[2]])

  fireEvent.click(screen.getByRole('button', { name: 'More actions for An article' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
  expect((await screen.findByRole('status')).textContent).toBe('Link copied.')
  expect(writeText).toHaveBeenCalledWith('https://developer.mozilla.org/en-US/docs/Web')

  fireEvent.click(screen.getByRole('button', { name: 'More actions for An article' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Couldn\'t copy the link.')
  expect(screen.queryByRole('status')).toBeNull()
})

test('BAC-93 R-15: chips count on All only, hide kinds with no items, and filter the loaded items', async () => {
  stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)

  expect(chip(/^All/)?.textContent).toBe('All 4')
  expect(chip(/^All/)?.getAttribute('aria-pressed')).toBe('true')
  expect(['Videos', 'Articles', 'Code'].map((name) => chip(name)?.textContent)).toEqual(['Videos', 'Articles', 'Code'])
  expect(chip('Shopping')).toBeNull()
  expect(chip('Social')).toBeNull()
  expect(chip('Other')).toBeNull()

  fireEvent.click(chip('Videos')!)
  expect(chip('Videos')?.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['A video', 'Another video'])
  fireEvent.click(chip('Code')!)
  expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['A repo'])
})

test('BAC-93 R-15: chips are hidden in search; the filter resets on account change', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  fireEvent.click(chip('Code')!)

  submitSearch('vite')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Search hit')]))
  await screen.findByText('Search hit')
  expect(screen.queryByRole('group', { name: 'Filter by kind' })).toBeNull()

  await signInWithRows('second@example.test', mixed)
  expect(chip(/^All/)?.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4)
})

test('BAC-93 R-15: deleting the last item of the chosen kind keeps the chip pressed and says so', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  fireEvent.click(chip('Code')!)

  fireEvent.click(await deleteMenuItem('A repo'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  // The delete reloads the list; the reload no longer has the repo.
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  act(() => harness.loaders[1](mixed.filter((item) => item.id !== 'c1')))

  expect(await screen.findByText('No links of this kind.')).toBeTruthy()
  expect(chip('Code')?.getAttribute('aria-pressed')).toBe('true')
  expect(chip(/^All/)?.textContent).toBe('All 3')
  fireEvent.click(chip(/^All/)!)
  expect(chip('Code')).toBeNull()
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3)
})

test('BAC-93 R-16: skeleton cards are hidden from assistive technology while the status says loading', async () => {
  stubFetch()
  const { container } = render(<App />)
  act(() => harness.listener?.(account('me@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(1))

  expect(screen.getByRole('status').textContent).toBe('Loading your items…')
  const skeleton = container.querySelector('.skeleton-grid')
  expect(skeleton?.getAttribute('aria-hidden')).toBe('true')
  expect(skeleton?.querySelectorAll('li')).toHaveLength(6)

  act(() => harness.loaders[0](mixed))
  await screen.findByText('A video')
  expect(container.querySelector('.skeleton-grid')).toBeNull()
})

test('BAC-93 R-9: previews are hidden and repeat no title as text', async () => {
  stubFetch()
  const { container } = render(<App />)
  await signInWithRows('me@example.test', mixed)
  const previews = container.querySelectorAll('.preview')
  expect(previews).toHaveLength(4)
  for (const preview of Array.from(previews)) {
    expect(preview.getAttribute('aria-hidden')).toBe('true')
    expect(preview.textContent?.replace(/[+−]/g, '')).toBe('')
  }
  expect(screen.getAllByText('A video')).toHaveLength(1)
})

// BAC-93 PR 3: list view and the view toggle.
const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

test('BAC-93 R-12: grid by default; List view shows rows and stores only the choice', async () => {
  stubFetch()
  const { container } = render(<App />)
  await signInWithRows('me@example.test', mixed)
  expect(pressed('Grid view')).toBe('true')
  expect(pressed('List view')).toBe('false')
  expect(container.querySelector('.card-grid')).not.toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(pressed('List view')).toBe('true')
  expect(container.querySelector('.card-grid')).toBeNull()
  expect(container.querySelectorAll('.list-row')).toHaveLength(4)
  expect({ ...localStorage }).toEqual({ 'tt.libraryView': 'list' })

  fireEvent.click(screen.getByRole('button', { name: 'Grid view' }))
  expect({ ...localStorage }).toEqual({ 'tt.libraryView': 'grid' })
})

test.each([
  ['list', 'list-row'],
  ['bogus', 'card'],
  ['', 'card'],
])('BAC-93 R-12: a stored %j opens the %s layout', async (stored, rowClass) => {
  localStorage.setItem('tt.libraryView', stored)
  stubFetch()
  const { container } = render(<App />)
  await signInWithRows('me@example.test', mixed)
  expect(container.querySelectorAll(`.items .${rowClass}`)).toHaveLength(4)
})

test('BAC-93 R-12: storage that throws means grid, and switching still works', async () => {
  vi.stubGlobal('localStorage', {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
  })
  stubFetch()
  const { container } = render(<App />)
  await signInWithRows('me@example.test', mixed)
  expect(pressed('Grid view')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(container.querySelectorAll('.list-row')).toHaveLength(4)
})

test('BAC-93 R-12: the toggle is shown only on the library', async () => {
  stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  expect(screen.getByRole('group', { name: 'Layout' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
  expect(screen.queryByRole('group', { name: 'Layout' })).toBeNull()
})

test('BAC-93 R-11: a list row has Open, Copy link and Delete; Delete opens the dialog and focus comes back to it', async () => {
  localStorage.setItem('tt.libraryView', 'list')
  stubFetch()
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  render(<App />)
  await signInWithRows('me@example.test', [mixed[2], { ...mixed[3], id: 'bad', title: 'Unsafe link', sourceUrl: 'javascript:alert(1)' }])

  expect(screen.getAllByRole('link', { name: 'Open source' })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Copy link for Unsafe link' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^More actions/ })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Copy link for An article' }))
  expect((await screen.findByRole('status')).textContent).toBe('Link copied.')
  expect(writeText).toHaveBeenCalledWith('https://developer.mozilla.org/en-US/docs/Web')

  const remove = screen.getByRole('button', { name: 'Delete Unsafe link' })
  remove.focus()
  fireEvent.click(remove)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(document.activeElement).toBe(remove)
})

test('BAC-93 R-11: rows show the time in day groups and the date in search results', async () => {
  localStorage.setItem('tt.libraryView', 'list')
  const requests = stubFetch()
  const { container } = render(<App />)
  await signInWithRows('me@example.test', [mixed[2]])
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(mixed[2].capturedAt))
  expect(container.querySelector('.list-meta')?.textContent).toBe(`developer.mozilla.org· ${time}`)
  expect(screen.getByRole('heading', { level: 3, name: 'An article' })).toBeTruthy()

  submitSearch('grid')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Search hit')]))
  await screen.findByText('Search hit')
  expect(container.querySelector('.list-meta')?.textContent).toContain(`· ${shortDate('2026-11-08T12:00:00Z')}`)
})

test('BAC-93 R-26: nothing is shown until Firebase reports who is signed in, so a reload does not flash the sign-in page', async () => {
  stubFetch()
  render(<App />)
  expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  expect(document.querySelector('main')?.getAttribute('aria-busy')).toBe('true')
  act(() => harness.listener?.(null))
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy()
})

test('BAC-93 R-25: the delete dialog\'s confirm button uses the danger colour; Cancel does not', async () => {
  stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  fireEvent.click(screen.getByRole('button', { name: 'More actions for An article' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete An article' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('button', { name: 'Delete item' }).className).toBe('danger-button')
  expect(within(dialog).getByRole('button', { name: 'Cancel' }).className).not.toContain('danger')
})

test('BAC-93 R-5: the count line is hidden while search results are shown', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithRows('me@example.test', mixed)
  expect(screen.getByText(`${mixed.length} links saved`)).toBeTruthy()
  submitSearch('vite')
  await answer(await nextRequest(requests, 1), page([row('r1', 'Search hit')]))
  await screen.findByText('Search hit')
  expect(screen.queryByText(/links? saved|Your latest/)).toBeNull()
})

// BAC-95: Load more in the library.
const loadMoreButton = () => screen.queryByRole('button', { name: 'Load more' })
/** Clicks Load more and waits for its request (it goes out after the token is read). */
async function clickLoadMore() {
  const before = harness.loaders.length
  fireEvent.click(loadMoreButton()!)
  await waitFor(() => expect(harness.loaders).toHaveLength(before + 1))
}
const titles = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)

async function signInWithPage(rows: Row[], cursor: string | null) {
  act(() => harness.listener?.(account('me@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(1))
  act(() => harness.loaders[0](rows, cursor))
  await screen.findByText(rows[0].title)
}

test('BAC-95 R-1 to R-3, R-7: Load more asks for the next page, appends it, skips shown ids and goes when no page is left', async () => {
  stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  expect(harness.cursors).toEqual([undefined])
  expect(screen.getByText('Your latest 2 links')).toBeTruthy()

  await clickLoadMore()
  expect(harness.cursors).toEqual([undefined, 'c2'])
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(loadMoreButton()!)
  expect(harness.cursors).toEqual([undefined, 'c2'])
  act(() => harness.loaders[1]([mixed[1], mixed[2], mixed[3]], null))

  await waitFor(() => expect(titles()).toEqual(['A video', 'Another video', 'An article', 'A repo']))
  expect(loadMoreButton()).toBeNull()
  expect(screen.getByText('4 links saved')).toBeTruthy()
  expect(chip(/^All/)?.textContent).toBe('All 4')
})

test('BAC-95 R-3, R-8: under a filter with no match, Load more stays and finds older items of that kind', async () => {
  stubFetch()
  render(<App />)
  await signInWithPage([mixed[0], mixed[2]], 'c2')
  fireEvent.click(chip('Articles')!)
  expect(titles()).toEqual(['An article'])
  fireEvent.click(chip(/^All/)!)
  fireEvent.click(chip('Videos')!)
  expect(titles()).toEqual(['A video'])

  await clickLoadMore()
  act(() => harness.loaders[1]([mixed[1], mixed[3]], 'c3'))
  await waitFor(() => expect(titles()).toEqual(['A video', 'Another video']))
  expect(chip('Videos')?.getAttribute('aria-pressed')).toBe('true')
  expect(chip('Code')).toBeTruthy()
  expect(loadMoreButton()).toBeTruthy()
})

test('BAC-95 R-8: a filter with no match while older items exist says to load more', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithPage([mixed[0], mixed[3]], 'c2')
  fireEvent.click(chip('Code')!)
  fireEvent.click(await deleteMenuItem('A repo'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  await waitFor(() => expect(harness.loaders).toHaveLength(2))
  act(() => harness.loaders[1]([mixed[0]], 'c2'))
  expect(await screen.findByText('No links of this kind in your latest 1. Load more to look further back.')).toBeTruthy()
})

test('BAC-95 R-4: a failed Load more keeps the items, says so and can be retried', async () => {
  stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()
  act(() => harness.failers[1](new Error('Could not load captured items.')))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not load captured items.')
  expect(titles()).toEqual(['A video', 'Another video'])
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('false')

  await clickLoadMore()
  expect(harness.cursors).toEqual([undefined, 'c2', 'c2'])
  expect(screen.queryByRole('alert')).toBeNull()
})

test('BAC-95 R-5: a Load more answer is dropped when a search started meanwhile; leaving the search starts at the first page', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()
  submitSearch('vite')
  act(() => harness.loaders[1]([mixed[2]], null))
  await answer(await nextRequest(requests, 1), page([row('r1', 'Search hit')]))
  await screen.findByText('Search hit')
  expect(loadMoreButton()).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  await waitFor(() => expect(harness.loaders).toHaveLength(3))
  expect(harness.cursors[2]).toBeUndefined()
  act(() => harness.loaders[2](mixed.slice(0, 2), 'c2'))
  await waitFor(() => expect(titles()).toEqual(['A video', 'Another video']))
  expect(screen.queryByText('An article')).toBeNull()
})

test('BAC-95 R-5: an account change drops a Load more in flight', async () => {
  stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()
  await signInWithRows('second@example.test', [mixed[3]])
  act(() => harness.loaders[1]([mixed[2]], null))
  await waitFor(() => expect(titles()).toEqual(['A repo']))
})

test('BAC-95 R-6: with older pages loaded, a delete removes the item in place and keeps the pages', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()
  act(() => harness.loaders[1](mixed.slice(2), 'c3'))
  await screen.findByText('A repo')

  fireEvent.click(await deleteMenuItem('An article'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  await waitFor(() => expect(titles()).toEqual(['A video', 'Another video', 'A repo']))
  expect(harness.loaders).toHaveLength(2)
  expect(screen.getByRole('status').textContent).toBe('Item deleted.')
  expect(loadMoreButton()).toBeTruthy()
})

test('BAC-95 R-5: after an account change, the new account\'s Load more is not held by the old request (review #173)', async () => {
  stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('true')

  act(() => harness.listener?.(account('second@example.test')))
  await waitFor(() => expect(harness.loaders).toHaveLength(3))
  act(() => harness.loaders[2]([mixed[3]], 'b2'))
  await screen.findByText('A repo')
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('false')

  // The old request settles later: nothing of it shows, the button stays usable.
  act(() => harness.loaders[1]([mixed[2]], null))
  await waitFor(() => expect(titles()).toEqual(['A repo']))
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('false')
})

test('BAC-95 R-5: a list load that lands while a Load more is in flight leaves the new button usable', async () => {
  const requests = stubFetch()
  render(<App />)
  await signInWithPage(mixed.slice(0, 2), 'c2')
  await clickLoadMore()

  // A delete with only the first page shown reloads the list.
  fireEvent.click(await deleteMenuItem('Another video'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }))
  await answer(await nextRequest(requests, 1), new Response(null, { status: 204 }))
  await waitFor(() => expect(harness.loaders).toHaveLength(3))
  act(() => harness.loaders[2]([mixed[0]], 'c2'))
  await waitFor(() => expect(titles()).toEqual(['A video']))
  expect(loadMoreButton()?.getAttribute('aria-disabled')).toBe('false')
})
