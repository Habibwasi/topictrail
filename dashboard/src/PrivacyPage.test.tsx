import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi, type Mock, type MockInstance } from 'vitest'
import { BACKUP_NOTE, DELETE_UNCONFIRMED, DELETING_ACCOUNT, EXPORT_PREPARING, EXPORT_SAVED, ME_SESSION_ENDED, PRIVACY_INTRO, PrivacyPage, SESSION_ENDED, SIGN_OUT_FAILED } from './PrivacyPage'
import { dayRangeToInstants } from './privacy'
import { signOut } from './firebase'

vi.mock('./firebase', () => ({ auth: {}, signOut: vi.fn(async () => undefined) }))

// The R-14/R-31 switches, all off unless a test turns one on.
const flags = vi.hoisted(() => ({ EXPORT_AVAILABLE: false, ACCOUNT_DELETE_AVAILABLE: false, ME_AVAILABLE: false }))
vi.mock('./features', () => flags)

const TOKEN = 'token-SECRET-123'
let user: { uid: string; email: string; getIdToken: Mock<(forceRefresh?: boolean) => Promise<string>> }

const baseSettings = {
  engagementThreshold: 0.1, continuationTimeSec: 5, trackingPaused: true, archiveGeneration: 987654,
  updatedAt: '2026-11-20T10:00:00Z', excludedSites: ['example.org', 'mail.google.com'],
}
const activeConsent = { id: 'c1', consentVersion: '2026-10-30', allowedTypes: ['VIDEO', 'ARTICLE'], givenAt: '2026-11-01T09:00:00Z', revokedAt: null }

type Handler = (init: RequestInit) => Response | Promise<Response>
let routes: Map<string, Handler[]>
let calls: Array<{ method: string; url: string; body?: string }>
let consoleSpies: MockInstance[]

const json = (body: unknown, status = 200) => () => Response.json(body, { status })
const problem = (status: number, code: string, detail = 'x') => () =>
  new Response(JSON.stringify({ type: 'about:blank', title: detail, status, code, detail }), { status, headers: { 'Content-Type': 'application/problem+json' } })

/** Responses for METHOD path, used in order; the last one repeats. */
function route(key: string, ...handlers: Handler[]) { routes.set(key, handlers) }
const callsTo = (key: string) => calls.filter((call) => `${call.method} ${call.url}` === key)

beforeEach(() => {
  Object.assign(flags, { EXPORT_AVAILABLE: false, ACCOUNT_DELETE_AVAILABLE: false, ME_AVAILABLE: false })
  user = { uid: 'uid-me', email: 'me@example.test', getIdToken: vi.fn(async () => TOKEN) }
  routes = new Map()
  calls = []
  route('GET /v1/settings', json(baseSettings))
  route('GET /v1/consent', json({ active: activeConsent }))
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url, body: typeof init.body === 'string' ? init.body : undefined })
    const handlers = routes.get(`${method} ${url}`)
    if (!handlers) throw new Error(`unexpected request ${method} ${url}`)
    const handler = handlers.length > 1 ? handlers.shift()! : handlers[0]
    return handler(init)
  }))
  consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((name) => vi.spyOn(console, name))
})

afterEach(() => {
  cleanup()
  const logged = consoleSpies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')
  for (const secret of [TOKEN, 'example.org', 'mail.google.com', 'example.com']) expect(logged).not.toContain(secret)
  // R-14, R-31: a switched-off endpoint is never called, whatever the test clicked.
  const off = { '/v1/export': !flags.EXPORT_AVAILABLE, '/v1/account': !flags.ACCOUNT_DELETE_AVAILABLE, '/v1/me': !flags.ME_AVAILABLE }
  for (const call of calls) {
    expect(call.url.startsWith('/v1/')).toBe(true)
    for (const [path, isOff] of Object.entries(off)) if (isOff) expect(call.url).not.toBe(path)
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function renderPage(onItemsChanged = vi.fn(), onAccountDeleted = vi.fn<(uid: string) => Promise<void>>(async () => undefined)) {
  const view = render(<PrivacyPage user={user} onItemsChanged={onItemsChanged} onAccountDeleted={onAccountDeleted} />)
  await screen.findByRole('heading', { name: 'Excluded sites' })
  return { ...view, onItemsChanged, onAccountDeleted }
}

const dialog = () => screen.getByRole('dialog')
const confirmIn = (name: string | RegExp) => fireEvent.click(within(dialog()).getByRole('button', { name }))

test('loads settings and consent together and shows them', async () => {
  await renderPage()
  expect(callsTo('GET /v1/settings')).toHaveLength(1)
  expect(callsTo('GET /v1/consent')).toHaveLength(1)
  expect(screen.getByText('example.org')).toBeTruthy()
  expect(screen.getByText('mail.google.com')).toBeTruthy()
  // BAC-93 R-22: the allowed types show as chips (changed on purpose; was the sentence "… video, article.").
  expect(screen.getAllByRole('listitem').map((chip) => chip.textContent).slice(0, 2)).toEqual(['Videos', 'Articles and web pages'])
})

test('BAC-93 R-22: the section nav links to each section, and there is one h1 in every state', async () => {
  const { unmount } = await renderPage()
  const nav = screen.getByRole('navigation', { name: 'Sections' })
  const links = within(nav).getAllByRole('link')
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['What may be captured', '#consent'], ['Excluded sites', '#sites'], ['Delete data', '#delete'], ['Account', '#account'],
  ])
  for (const link of links) {
    const section = document.querySelector(link.getAttribute('href')!)
    expect(section?.tagName).toBe('SECTION')
    expect(section?.querySelector('h2')).toBeTruthy()
  }
  expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Privacy settings'])
  expect(screen.getByText(PRIVACY_INTRO)).toBeTruthy()

  // A click moves focus to the section's heading and leaves the address bar alone.
  const before = window.location.href
  fireEvent.click(links[2])
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Delete data' }))
  expect(window.location.href).toBe(before)
  expect(links[2].getAttribute('aria-current')).toBe('location')
  unmount()

  // While loading: the title and intro, no sections yet.
  render(<PrivacyPage user={{ ...user, getIdToken: () => new Promise<string>(() => undefined) }} onItemsChanged={vi.fn()} onAccountDeleted={vi.fn()} />)
  expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Privacy settings'])
  expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull()
})

test('BAC-93 R-22: consent shows "Consent given on" and the chips; a default site has the pill, another site does not', async () => {
  await renderPage()
  const consent = screen.getByRole('region', { name: 'What TopicTrail may capture' })
  expect(consent.textContent).toContain('Consent given on')
  expect(within(consent).getAllByRole('listitem').map((chip) => chip.textContent)).toEqual(['Videos', 'Articles and web pages'])
  expect(screen.getByText('mail.google.com').closest('li')?.textContent).toContain('Excluded by default.')
  expect(screen.getByText('example.org').closest('li')?.textContent).not.toContain('Excluded by default.')
})

test('a failed load shows a friendly alert and Try again, and no controls', async () => {
  route('GET /v1/settings', problem(500, 'INTERNAL', 'stack trace here'), json(baseSettings))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} onAccountDeleted={vi.fn(async () => undefined)} />)
  expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  expect(screen.queryByText('stack trace here')).toBeNull()
  for (const name of [/Add site/, /Remove/, /Delete/, /Withdraw/]) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('heading', { name: 'Excluded sites' })
  expect(callsTo('GET /v1/settings')).toHaveLength(2)
})

test('dialog first; Cancel and Escape send nothing; confirm sends one PATCH and blocks a second', async () => {
  let release: (response: Response) => void = () => undefined
  route('PATCH /v1/settings', () => new Promise<Response>((resolve) => { release = resolve }))
  await renderPage()
  const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Remove example.org' }))

  remove()
  expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  remove()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(callsTo('PATCH /v1/settings')).toHaveLength(0)

  remove()
  confirmIn('Remove site')
  await waitFor(() => expect(callsTo('PATCH /v1/settings')).toHaveLength(1))
  expect((within(dialog()).getByRole('button', { name: 'Remove site' }) as HTMLButtonElement).disabled).toBe(true)
  confirmIn('Remove site')
  expect(callsTo('PATCH /v1/settings')).toHaveLength(1)

  await act(async () => release(Response.json({ ...baseSettings, excludedSites: ['mail.google.com'] })))
  expect((await screen.findByRole('status')).textContent).toBe('example.org is no longer excluded.')
})

test('the page has no tracking control: pausing lives only in the extension', async () => {
  await renderPage()
  expect(screen.queryByRole('button', { name: /tracking/i })).toBeNull()
  expect(screen.queryByText(/Tracking is (on|paused)/)).toBeNull()
})

test('adding a site sends the old list plus the normalized host and renders the list the server returned', async () => {
  route('PATCH /v1/settings', json({ ...baseSettings, excludedSites: ['example.com', 'server-picked.net'] }))
  await renderPage()
  fireEvent.change(screen.getByLabelText('Add site'), { target: { value: ' HTTPS://Example.COM/path ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
  expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
  confirmIn('Exclude site')
  await screen.findByText('server-picked.net')
  expect(JSON.parse(callsTo('PATCH /v1/settings')[0].body!)).toEqual({ excludedSites: ['example.org', 'mail.google.com', 'example.com'] })
  expect(screen.queryByText('example.org')).toBeNull()
})

test('an invalid or duplicate site shows an inline message and sends nothing', async () => {
  await renderPage()
  const field = screen.getByLabelText('Add site')
  fireEvent.change(field, { target: { value: 'not a host!' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
  expect(screen.getByText('Enter a site like example.com.')).toBeTruthy()
  fireEvent.change(field, { target: { value: 'https://Mail.Google.com/inbox' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
  expect(screen.getByText('mail.google.com is already excluded.')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
})

test('with 500 sites adding is disabled and the reason is shown', async () => {
  const sites = Array.from({ length: 500 }, (_, index) => `site${index}.test`)
  route('GET /v1/settings', json({ ...baseSettings, excludedSites: sites }))
  await renderPage()
  expect((screen.getByRole('button', { name: 'Add site' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText(/at most 500 sites/)).toBeTruthy()
})

test('removing a site sends the list without it; only default sites get the default-list line', async () => {
  route('PATCH /v1/settings', json({ ...baseSettings, excludedSites: ['mail.google.com'] }))
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: 'Remove mail.google.com' }))
  expect(dialog().textContent).toMatch(/excluded by default because it is sensitive/)
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))

  fireEvent.click(screen.getByRole('button', { name: 'Remove example.org' }))
  expect(dialog().textContent).toMatch(/may capture pages on example.org again/)
  expect(dialog().textContent).not.toMatch(/by default/)
  confirmIn('Remove site')
  await waitFor(() => expect(screen.queryByText('example.org')).toBeNull())
  expect(JSON.parse(callsTo('PATCH /v1/settings')[0].body!)).toEqual({ excludedSites: ['mail.google.com'] })
})

test('a 422 for a site shows the site message, never the problem detail, and keeps the list', async () => {
  route('PATCH /v1/settings', problem(422, 'VALIDATION_FAILED', 'DETAIL-MARKER'))
  await renderPage()
  fireEvent.change(screen.getByLabelText('Add site'), { target: { value: 'example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add site' }))
  confirmIn('Exclude site')
  expect((await screen.findByRole('alert')).textContent).toBe('The server didn\'t accept this site.')
  expect(document.body.textContent).not.toContain('DETAIL-MARKER')
  expect(screen.getByText('example.org')).toBeTruthy()
  expect(screen.queryByText('example.com')).toBeNull()
})

test('withdrawing consent calls DELETE /v1/consent, reloads consent and shows paused with no consent', async () => {
  route('GET /v1/settings', json({ ...baseSettings, trackingPaused: false }))
  route('GET /v1/consent', json({ active: activeConsent }), json({ active: null }))
  route('DELETE /v1/consent', json({ ...baseSettings, trackingPaused: true, archiveGeneration: 987655 }))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} onAccountDeleted={vi.fn(async () => undefined)} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw consent' }))
  expect(dialog().textContent).toMatch(/hasn't uploaded yet are discarded/)
  confirmIn('Withdraw consent')
  expect((await screen.findByRole('status')).textContent).toBe('Consent withdrawn. Tracking is paused.')
  expect(callsTo('DELETE /v1/consent')).toHaveLength(1)
  expect(callsTo('GET /v1/consent')).toHaveLength(2)
  expect(screen.getByText(/No active consent/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull()
})

test('a withdrawal that succeeded shows no consent even when the consent reload fails', async () => {
  route('GET /v1/settings', json({ ...baseSettings, trackingPaused: false }))
  route('GET /v1/consent', json({ active: activeConsent }), problem(500, 'INTERNAL', 'db down'))
  route('DELETE /v1/consent', json({ ...baseSettings, trackingPaused: true, archiveGeneration: 987655 }))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} onAccountDeleted={vi.fn(async () => undefined)} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw consent' }))
  confirmIn('Withdraw consent')
  expect((await screen.findByRole('status')).textContent).toBe('Consent withdrawn. Tracking is paused.')
  expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.')
  expect(screen.getByText(/No active consent/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull()
  expect(document.body.textContent).not.toMatch(/db down/)
})

test('with no active consent there is no withdraw button and the page points to the extension', async () => {
  route('GET /v1/consent', json({ active: null }))
  await renderPage()
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull()
  expect(screen.getByText(/Consent is given in the TopicTrail extension/)).toBeTruthy()
})

test('the range form refuses an empty field or a reversed range without a request', async () => {
  await renderPage()
  fireEvent.change(screen.getByLabelText('First captured from'), { target: { value: '2026-10-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete range' }))
  expect(screen.getByText('Choose both days.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('to (inclusive)'), { target: { value: '2026-09-30' } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete range' }))
  expect(screen.getByText('The first day must not be after the last day.')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
})

test('range delete explains the first-capture rule, sends the instants and reports the count', async () => {
  let release: (response: Response) => void = () => undefined
  route('POST /v1/items/delete', () => new Promise<Response>((resolve) => { release = resolve }), json({ deletedCount: 0, archiveGeneration: 987656 }))
  const { onItemsChanged } = await renderPage()
  fireEvent.change(screen.getByLabelText('First captured from'), { target: { value: '2026-10-01' } })
  fireEvent.change(screen.getByLabelText('to (inclusive)'), { target: { value: '2026-10-07' } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete range' }))
  expect(dialog().textContent).toMatch(/first captured/)
  expect(dialog().textContent).toMatch(/again in that range stay/)
  expect(dialog().textContent).toContain(BACKUP_NOTE)
  confirmIn('Delete items')
  await waitFor(() => expect(callsTo('POST /v1/items/delete')).toHaveLength(1))
  expect(JSON.parse(callsTo('POST /v1/items/delete')[0].body!)).toEqual(dayRangeToInstants('2026-10-01', '2026-10-07'))
  expect(screen.getByText('example.org')).toBeTruthy()
  expect(onItemsChanged).not.toHaveBeenCalled()

  await act(async () => release(Response.json({ deletedCount: 2, archiveGeneration: 987655 })))
  expect((await screen.findByRole('status')).textContent).toBe('Deleted 2 items.')
  expect(onItemsChanged).toHaveBeenCalledTimes(1)
  expect(callsTo('GET /v1/settings')).toHaveLength(2)

  fireEvent.click(screen.getByRole('button', { name: 'Delete range' }))
  confirmIn('Delete items')
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No items were first captured in that range.'))
  expect(onItemsChanged).toHaveBeenCalledTimes(2)
  expect(callsTo('GET /v1/settings')).toHaveLength(3)
  expect(document.body.textContent).not.toMatch(/98765/)
})

test('delete all needs DELETE typed exactly, then sends all: true and reports the count', async () => {
  route('POST /v1/items/delete', json({ deletedCount: 7, archiveGeneration: 987655 }))
  const { onItemsChanged } = await renderPage()
  fireEvent.click(screen.getByRole('button', { name: 'Delete all data' }))
  expect(dialog().textContent).toMatch(/account, settings and consent history stay/)
  expect(dialog().textContent).toContain(BACKUP_NOTE)
  const confirm = within(dialog()).getByRole('button', { name: 'Delete all data' }) as HTMLButtonElement
  const phrase = within(dialog()).getByLabelText('Type DELETE to confirm')
  expect(confirm.disabled).toBe(true)
  for (const wrong of ['delete', 'DELETE ', 'DELET']) {
    fireEvent.change(phrase, { target: { value: wrong } })
    expect(confirm.disabled).toBe(true)
  }
  fireEvent.change(phrase, { target: { value: 'DELETE' } })
  expect(confirm.disabled).toBe(false)
  fireEvent.click(confirm)
  expect((await screen.findByRole('status')).textContent).toBe('Deleted 7 items.')
  expect(JSON.parse(callsTo('POST /v1/items/delete')[0].body!)).toEqual({ all: true })
  expect(onItemsChanged).toHaveBeenCalledTimes(1)
  expect(callsTo('GET /v1/settings')).toHaveLength(2)
  expect(document.body.textContent).not.toMatch(/98765/)
})

test('export and delete-account are disabled with a visible reason and send nothing', async () => {
  await renderPage()
  for (const [name, reason] of [['Export my data', 'Export is not available yet.'], ['Delete my account', 'Account deletion is not available yet.']]) {
    const button = screen.getByRole('button', { name }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    const describedBy = button.getAttribute('aria-describedby')
    expect(describedBy && document.getElementById(describedBy)?.textContent).toBe(reason)
    fireEvent.click(button)
  }
  expect(calls).toHaveLength(2)
})

test('the account section shows the Firebase email and signs out', async () => {
  await renderPage()
  expect(screen.getByText(/me@example.test/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(signOut).toHaveBeenCalledTimes(1)
})

// Export and account (R-26 to R-31)
const EXPORT_MARKER = 'EXPORT-MARKER-4f1c'
const exportFile = () => new Response(JSON.stringify({ formatVersion: 1, items: [{ title: EXPORT_MARKER }] }), {
  status: 200,
  headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="topictrail-export-2026-11-24.json"' },
})

/** Stubs the object-URL functions jsdom lacks and records each anchor click with its state at that moment. */
function stubDownload() {
  const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:topictrail/1')
  const revokeObjectURL = vi.fn<(url: string) => void>()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  const clicks: Array<{ href: string; download: string; inDocument: boolean; revokedBefore: boolean }> = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download, inDocument: document.body.contains(this), revokedBefore: revokeObjectURL.mock.calls.length > 0 })
  })
  return { createObjectURL, revokeObjectURL, clicks }
}

const exportButton = () => screen.getByRole('button', { name: 'Export my data' }) as HTMLButtonElement

test('with export on, the reason line and aria-describedby are gone', async () => {
  flags.EXPORT_AVAILABLE = true
  await renderPage()
  expect(exportButton().disabled).toBe(false)
  expect(exportButton().getAttribute('aria-describedby')).toBeNull()
  expect(screen.queryByText('Export is not available yet.')).toBeNull()
})

test('export: preparing and disabled while pending, then an anchor is added, clicked and removed; the URL is revoked in a later task', async () => {
  flags.EXPORT_AVAILABLE = true
  const { createObjectURL, revokeObjectURL, clicks } = stubDownload()
  let release: (response: Response) => void = () => undefined
  route('GET /v1/export', () => new Promise<Response>((resolve) => { release = resolve }))
  await renderPage()

  fireEvent.click(exportButton())
  expect(screen.getByRole('status').textContent).toBe(EXPORT_PREPARING)
  await waitFor(() => expect(callsTo('GET /v1/export')).toHaveLength(1))
  expect(exportButton().disabled).toBe(true)
  fireEvent.click(exportButton())
  expect(callsTo('GET /v1/export')).toHaveLength(1)

  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true })
  await act(async () => release(exportFile()))
  await waitFor(() => expect(clicks).toHaveLength(1))
  expect(clicks[0]).toEqual({ href: 'blob:topictrail/1', download: 'topictrail-export-2026-11-24.json', inDocument: true, revokedBefore: false })
  expect(document.querySelector('a[download]')).toBeNull()
  expect(createObjectURL).toHaveBeenCalledTimes(1)
  expect(revokeObjectURL).not.toHaveBeenCalled()
  vi.runOnlyPendingTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:topictrail/1')

  await waitFor(() => expect(screen.getByRole('status').textContent).toBe(EXPORT_SAVED))
  expect(exportButton().disabled).toBe(false)
})

test('the export body appears nowhere on the page, in the console or in browser storage', async () => {
  flags.EXPORT_AVAILABLE = true
  const { createObjectURL } = stubDownload()
  const openDatabase = vi.fn()
  vi.stubGlobal('indexedDB', { open: openDatabase })
  localStorage.clear()
  sessionStorage.clear()
  route('GET /v1/export', exportFile)
  await renderPage()

  fireEvent.click(exportButton())
  await screen.findByText(EXPORT_SAVED)
  expect(await createObjectURL.mock.calls[0][0].text()).toContain(EXPORT_MARKER)
  expect(document.documentElement.outerHTML).not.toContain(EXPORT_MARKER)
  const logged = consoleSpies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')
  expect(logged).not.toContain(EXPORT_MARKER)
  expect(localStorage.length).toBe(0)
  expect(sessionStorage.length).toBe(0)
  expect(openDatabase).not.toHaveBeenCalled()
})

test('a failed export shows the friendly message and saves nothing', async () => {
  flags.EXPORT_AVAILABLE = true
  const { clicks } = stubDownload()
  route('GET /v1/export', problem(503, 'UNAVAILABLE', 'DETAIL-MARKER'))
  await renderPage()
  fireEvent.click(exportButton())
  expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  expect(screen.queryByRole('status')).toBeNull()
  expect(clicks).toHaveLength(0)
  expect(document.body.textContent).not.toContain('DETAIL-MARKER')
  expect(exportButton().disabled).toBe(false)
})

test('/v1/me: the account email and Member since date replace the Firebase email', async () => {
  flags.ME_AVAILABLE = true
  route('GET /v1/me', json({ id: 'u1', email: 'server@example.test', createdAt: '2026-10-05T12:00:00Z' }))
  await renderPage()
  expect(await screen.findByText(`Member since ${new Date('2026-10-05T12:00:00Z').toLocaleDateString()}`)).toBeTruthy()
  expect(screen.getByText('Signed in as server@example.test')).toBeTruthy()
})

test('/v1/me failing keeps the Firebase email without a date; a 401 says the session ended', async () => {
  flags.ME_AVAILABLE = true
  route('GET /v1/me', problem(500, 'INTERNAL', 'DETAIL-MARKER'))
  await renderPage()
  await waitFor(() => expect(callsTo('GET /v1/me')).toHaveLength(1))
  await act(async () => undefined)
  expect(screen.getByText('Signed in as me@example.test')).toBeTruthy()
  expect(screen.queryByText(/Member since/)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  cleanup()

  route('GET /v1/me', problem(401, 'UNAUTHENTICATED'))
  await renderPage()
  expect((await screen.findByRole('alert')).textContent).toBe(ME_SESSION_ENDED)
  expect(screen.getByText('Signed in as me@example.test')).toBeTruthy()
  expect(screen.queryByText(/Member since/)).toBeNull()
})

function openAccountDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  return {
    phrase: within(dialog()).getByLabelText(/^Type /) as HTMLInputElement,
    confirm: within(dialog()).getByRole('button', { name: 'Delete my account' }) as HTMLButtonElement,
  }
}

test('delete-account dialog: says what is lost and what stays, and needs the email (case and spaces ignored)', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  await renderPage()
  const deleteButton = screen.getByRole('button', { name: 'Delete my account' })
  expect(deleteButton.getAttribute('aria-describedby')).toBeNull()
  expect(screen.queryByText('Account deletion is not available yet.')).toBeNull()

  const { phrase, confirm } = openAccountDialog()
  const text = dialog().textContent
  for (const point of [
    /account and every item, topic, summary, setting and consent record are deleted/,
    /can't be recovered/,
    /Encrypted backups become unreadable when the scheduled destruction of your account's key completes/,
    /Signing in again on any device starts a new, empty account/,
    /Export your data first/,
    /Captured items the TopicTrail extension hasn't uploaded yet, and its stored settings, stay on that computer\. Remove the extension from Chrome to delete them\./,
  ]) expect(text).toMatch(point)

  expect(confirm.disabled).toBe(true)
  for (const wrong of ['other@example.test', 'me@example', 'DELETE']) {
    fireEvent.change(phrase, { target: { value: wrong } })
    expect(confirm.disabled).toBe(true)
  }
  fireEvent.change(phrase, { target: { value: '  ME@Example.TEST ' } })
  expect(confirm.disabled).toBe(false)
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(callsTo('DELETE /v1/account')).toHaveLength(0)
})

test('the email to type is fixed when the dialog opens; a /v1/me answer arriving later does not change it', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  flags.ME_AVAILABLE = true
  let release: (response: Response) => void = () => undefined
  route('GET /v1/me', () => new Promise<Response>((resolve) => { release = resolve }))
  await renderPage()

  const { phrase, confirm } = openAccountDialog()
  expect(within(dialog()).getByText('Type me@example.test to confirm')).toBeTruthy()
  await act(async () => release(Response.json({ id: 'u1', email: 'server@example.test', createdAt: '2026-10-05T12:00:00Z' })))
  await screen.findByText(/Member since/)
  expect(within(dialog()).getByText('Type me@example.test to confirm')).toBeTruthy()
  fireEvent.change(phrase, { target: { value: 'server@example.test' } })
  expect(confirm.disabled).toBe(true)
  fireEvent.change(phrase, { target: { value: 'me@example.test' } })
  expect(confirm.disabled).toBe(false)

  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  openAccountDialog()
  expect(within(dialog()).getByText('Type server@example.test to confirm')).toBeTruthy()
})

const firebaseError = (code: string) => Object.assign(new Error('Firebase error'), { code })

/** Opens the delete-account dialog, types the email and confirms. */
function confirmAccountDeletion() {
  const { phrase, confirm } = openAccountDialog()
  fireEvent.change(phrase, { target: { value: 'me@example.test' } })
  fireEvent.click(confirm)
  return confirm
}

test('a refresh failing for any other reason shows the session message and sends no DELETE', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  for (const failure of [firebaseError('auth/network-request-failed'), firebaseError('auth/internal-error'), new Error('no code')]) {
    user.getIdToken.mockImplementation(async (forceRefresh?: boolean) => {
      if (forceRefresh) throw failure
      return TOKEN
    })
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(SESSION_ENDED)
    expect(user.getIdToken).toHaveBeenCalledWith(true)
    expect(onAccountDeleted).not.toHaveBeenCalled()
    cleanup()
  }
  expect(callsTo('DELETE /v1/account')).toHaveLength(0)
})

test.each(['auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found'])(
  'a refresh failing with %s means the account is gone: reported as deleted without a DELETE',
  async (code) => {
    flags.ACCOUNT_DELETE_AVAILABLE = true
    user.getIdToken.mockImplementation(async (forceRefresh?: boolean) => {
      if (forceRefresh) throw firebaseError(code)
      return TOKEN
    })
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledWith('uid-me'))
    expect(callsTo('DELETE /v1/account')).toHaveLength(0)
  },
)

test('the uid reported is the one captured when the dialog opened', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  route('DELETE /v1/account', () => new Response(null, { status: 202 }))
  const { onAccountDeleted } = await renderPage()
  const { phrase, confirm } = openAccountDialog()
  user.uid = 'uid-changed-later'
  fireEvent.change(phrase, { target: { value: 'me@example.test' } })
  fireEvent.click(confirm)
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledWith('uid-me'))
})

test('after a lost 202, the retry\'s user-token-expired refresh ends as deleted', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  route('DELETE /v1/account', () => { throw new TypeError('Failed to fetch') })
  const { onAccountDeleted } = await renderPage()
  const confirm = confirmAccountDeletion()
  expect((await within(dialog()).findByRole('alert')).textContent).toBe(DELETE_UNCONFIRMED)
  // The server deleted the Firebase user before the answer was lost; Firebase reports that as an expired token.
  user.getIdToken.mockImplementation(async (forceRefresh?: boolean) => {
    if (forceRefresh) throw firebaseError('auth/user-token-expired')
    return TOKEN
  })
  fireEvent.click(confirm)
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledTimes(1))
  expect(callsTo('DELETE /v1/account')).toHaveLength(1)
})

test('202 or a later 401 ACCOUNT_DELETED refreshes the token first and reports the deletion once, with the uid', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  for (const answer of [() => new Response(null, { status: 202 }), problem(401, 'ACCOUNT_DELETED')]) {
    route('DELETE /v1/account', answer)
    user.getIdToken.mockClear()
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledTimes(1))
    expect(onAccountDeleted).toHaveBeenCalledWith('uid-me')
    expect(user.getIdToken).toHaveBeenLastCalledWith(true)
    cleanup()
  }
  expect(callsTo('DELETE /v1/account')).toHaveLength(2)
})

test('any other 401 is a refused token: the session message, dialog open, nothing reported as deleted', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  for (const answer of [problem(401, 'UNAUTHENTICATED'), () => new Response('not problem json', { status: 401 })]) {
    route('DELETE /v1/account', answer)
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(SESSION_ENDED)
    expect(dialog()).toBeTruthy()
    expect(onAccountDeleted).not.toHaveBeenCalled()
    cleanup()
  }
  expect(callsTo('DELETE /v1/account')).toHaveLength(2)
})

test('only 202 counts: 200 and 204 are "couldn\'t confirm"', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  for (const status of [200, 204]) {
    route('DELETE /v1/account', () => new Response(null, { status }))
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(DELETE_UNCONFIRMED)
    expect(onAccountDeleted).not.toHaveBeenCalled()
    cleanup()
  }
})

test('429, 403, 404 and 405 are a clear "not deleted"; any other 4xx is "couldn\'t confirm"', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  for (const [status, code, message] of [
    [429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.'],
    [403, 'FORBIDDEN', 'Something went wrong. Try again.'],
    [404, 'NOT_FOUND', 'Something went wrong. Try again.'],
    [405, '', 'Something went wrong. Try again.'],
    [408, '', DELETE_UNCONFIRMED],
    [499, '', DELETE_UNCONFIRMED],
    [409, 'CONFLICT', DELETE_UNCONFIRMED],
  ] as const) {
    route('DELETE /v1/account', problem(status, code, 'DETAIL-MARKER'))
    const { onAccountDeleted } = await renderPage()
    confirmAccountDeletion()
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(message)
    expect(document.body.textContent).not.toContain('DETAIL-MARKER')
    expect(onAccountDeleted).not.toHaveBeenCalled()
    cleanup()
  }
})

test('a network error or 5xx keeps the dialog open with "couldn\'t confirm"; retrying is safe; the run is announced', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  let release: (response: Response) => void = () => undefined
  route('DELETE /v1/account',
    () => { throw new TypeError('Failed to fetch') },
    problem(500, 'INTERNAL', 'DETAIL-MARKER'),
    () => new Promise<Response>((resolve) => { release = resolve }))
  const { onAccountDeleted } = await renderPage()
  const confirm = confirmAccountDeletion()
  expect((await within(dialog()).findByRole('alert')).textContent).toBe(DELETE_UNCONFIRMED)
  fireEvent.click(confirm)
  await waitFor(() => expect(callsTo('DELETE /v1/account')).toHaveLength(2))
  await waitFor(() => expect(confirm.disabled).toBe(false))
  expect(within(dialog()).getByRole('alert').textContent).toBe(DELETE_UNCONFIRMED)
  expect(document.body.textContent).not.toContain('DETAIL-MARKER')

  fireEvent.click(confirm)
  await waitFor(() => expect(callsTo('DELETE /v1/account')).toHaveLength(3))
  expect(confirm.disabled).toBe(true)
  expect(within(dialog()).getByRole('status').textContent).toBe(DELETING_ACCOUNT)
  await act(async () => release(new Response(null, { status: 202 })))
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledTimes(1))
})

test('two clicks before React re-renders send one DELETE (the in-flight guard, not the disabled button)', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  let release: (response: Response) => void = () => undefined
  route('DELETE /v1/account', () => new Promise<Response>((resolve) => { release = resolve }))
  const { onAccountDeleted } = await renderPage()
  const { phrase, confirm } = openAccountDialog()
  fireEvent.change(phrase, { target: { value: 'me@example.test' } })
  act(() => {
    confirm.click()
    expect(confirm.disabled).toBe(false)
    confirm.click()
  })
  await waitFor(() => expect(callsTo('DELETE /v1/account')).toHaveLength(1))
  await act(async () => release(new Response(null, { status: 202 })))
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledTimes(1))
  expect(callsTo('DELETE /v1/account')).toHaveLength(1)
  expect(user.getIdToken.mock.calls.filter(([force]) => force === true)).toHaveLength(1)
})

test('a result that arrives after the page closed is still reported with the uid', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  let release: (response: Response) => void = () => undefined
  route('DELETE /v1/account', () => new Promise<Response>((resolve) => { release = resolve }))
  const { onAccountDeleted, unmount } = await renderPage()
  confirmAccountDeletion()
  await waitFor(() => expect(callsTo('DELETE /v1/account')).toHaveLength(1))
  unmount()
  await act(async () => release(new Response(null, { status: 202 })))
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledWith('uid-me'))
})

test('a failed sign-out after the deletion says so and lets the user try again', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  route('DELETE /v1/account', () => new Response(null, { status: 202 }))
  const onAccountDeleted = vi.fn<(uid: string) => Promise<void>>()
    .mockRejectedValueOnce(new Error('sign-out failed'))
    .mockResolvedValue(undefined)
  await renderPage(vi.fn(), onAccountDeleted)
  const confirm = confirmAccountDeletion()
  expect((await within(dialog()).findByRole('alert')).textContent).toBe(SIGN_OUT_FAILED)
  expect(confirm.disabled).toBe(false)
  // The retry only signs out again: no second refresh and no second DELETE.
  fireEvent.click(confirm)
  await waitFor(() => expect(onAccountDeleted).toHaveBeenCalledTimes(2))
  expect(onAccountDeleted).toHaveBeenLastCalledWith('uid-me')
  expect(callsTo('DELETE /v1/account')).toHaveLength(1)
  expect(user.getIdToken.mock.calls.filter(([force]) => force === true)).toHaveLength(1)
})

test('"Delete my account" announces its dialog and is disabled while an export runs or another dialog is open', async () => {
  flags.ACCOUNT_DELETE_AVAILABLE = true
  flags.EXPORT_AVAILABLE = true
  stubDownload()
  let release: (response: Response) => void = () => undefined
  route('GET /v1/export', () => new Promise<Response>((resolve) => { release = resolve }))
  await renderPage()
  const deleteButton = () => screen.getByRole('button', { name: 'Delete my account' }) as HTMLButtonElement
  expect(deleteButton().getAttribute('aria-haspopup')).toBe('dialog')

  fireEvent.click(screen.getByRole('button', { name: 'Remove example.org' }))
  expect(deleteButton().disabled).toBe(true)
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  expect(deleteButton().disabled).toBe(false)

  fireEvent.click(exportButton())
  expect(deleteButton().disabled).toBe(true)
  await waitFor(() => expect(callsTo('GET /v1/export')).toHaveLength(1))
  await act(async () => release(exportFile()))
  await screen.findByText(EXPORT_SAVED)
  expect(deleteButton().disabled).toBe(false)
})

test('an export that arrives after the page closed is not saved', async () => {
  flags.EXPORT_AVAILABLE = true
  const { createObjectURL, clicks } = stubDownload()
  let release: (response: Response) => void = () => undefined
  route('GET /v1/export', () => new Promise<Response>((resolve) => { release = resolve }))
  const { unmount } = await renderPage()
  fireEvent.click(exportButton())
  await waitFor(() => expect(callsTo('GET /v1/export')).toHaveLength(1))
  unmount()
  await act(async () => release(exportFile()))
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(createObjectURL).not.toHaveBeenCalled()
  expect(clicks).toHaveLength(0)
})
