import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from 'vitest'
import { PrivacyPage } from './PrivacyPage'
import { dayRangeToInstants } from './privacy'
import { signOut } from './firebase'

vi.mock('./firebase', () => ({ auth: {}, signOut: vi.fn(async () => undefined) }))

const TOKEN = 'token-SECRET-123'
const user = { email: 'me@example.test', getIdToken: async () => TOKEN }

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
  for (const call of calls) {
    expect(call.url.startsWith('/v1/')).toBe(true)
    expect(call.url).not.toMatch(/^\/v1\/(export|account)/)
  }
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function renderPage(onItemsChanged = vi.fn()) {
  const view = render(<PrivacyPage user={user} onItemsChanged={onItemsChanged} />)
  await screen.findByText(/Tracking is paused/)
  return { ...view, onItemsChanged }
}

const dialog = () => screen.getByRole('dialog')
const confirmIn = (name: string | RegExp) => fireEvent.click(within(dialog()).getByRole('button', { name }))

test('loads settings and consent together and shows them', async () => {
  await renderPage()
  expect(callsTo('GET /v1/settings')).toHaveLength(1)
  expect(callsTo('GET /v1/consent')).toHaveLength(1)
  expect(screen.getByText('example.org')).toBeTruthy()
  expect(screen.getByText('mail.google.com')).toBeTruthy()
  expect(screen.getByText(/video, article/)).toBeTruthy()
})

test('a failed load shows a friendly alert and Try again, and no controls', async () => {
  route('GET /v1/settings', problem(500, 'INTERNAL', 'stack trace here'), json(baseSettings))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} />)
  expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  expect(screen.queryByText('stack trace here')).toBeNull()
  for (const name of [/tracking/i, /Add site/, /Remove/, /Delete/, /Withdraw/]) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText(/Tracking is paused/)
  expect(callsTo('GET /v1/settings')).toHaveLength(2)
})

test('resume tracking: dialog first; Cancel and Escape send nothing; confirm sends one PATCH', async () => {
  let release: (response: Response) => void = () => undefined
  route('PATCH /v1/settings', () => new Promise<Response>((resolve) => { release = resolve }))
  await renderPage()

  fireEvent.click(screen.getByRole('button', { name: 'Resume tracking' }))
  expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Resume tracking' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(callsTo('PATCH /v1/settings')).toHaveLength(0)

  fireEvent.click(screen.getByRole('button', { name: 'Resume tracking' }))
  confirmIn('Resume tracking')
  await waitFor(() => expect(callsTo('PATCH /v1/settings')).toHaveLength(1))
  expect(JSON.parse(callsTo('PATCH /v1/settings')[0].body!)).toEqual({ trackingPaused: false })
  expect((within(dialog()).getByRole('button', { name: 'Resume tracking' }) as HTMLButtonElement).disabled).toBe(true)
  confirmIn('Resume tracking')
  expect(callsTo('PATCH /v1/settings')).toHaveLength(1)

  await act(async () => release(Response.json({ ...baseSettings, trackingPaused: false })))
  expect((await screen.findByRole('status')).textContent).toBe('Tracking resumed.')
  expect(screen.getByText(/Tracking is on/)).toBeTruthy()
})

test('pause tracking says the extension picks it up within 5 minutes', async () => {
  route('GET /v1/settings', json({ ...baseSettings, trackingPaused: false }))
  route('PATCH /v1/settings', json(baseSettings))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Pause tracking' }))
  expect(dialog().textContent).toMatch(/within 5 minutes/)
  confirmIn('Pause tracking')
  expect((await screen.findByRole('status')).textContent).toBe('Tracking paused.')
  expect(JSON.parse(callsTo('PATCH /v1/settings')[0].body!)).toEqual({ trackingPaused: true })
  expect(screen.getByText(/Tracking is paused/)).toBeTruthy()
})

test('resume refused with CONSENT_REQUIRED shows the consent message and stays paused', async () => {
  route('PATCH /v1/settings', problem(403, 'CONSENT_REQUIRED'))
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: 'Resume tracking' }))
  confirmIn('Resume tracking')
  expect((await screen.findByRole('alert')).textContent).toBe('Give consent in the TopicTrail extension first, then resume tracking.')
  expect(screen.getByText(/Tracking is paused/)).toBeTruthy()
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
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw consent' }))
  expect(dialog().textContent).toMatch(/hasn't uploaded yet are discarded/)
  confirmIn('Withdraw consent')
  expect((await screen.findByRole('status')).textContent).toBe('Consent withdrawn. Tracking is paused.')
  expect(callsTo('DELETE /v1/consent')).toHaveLength(1)
  expect(callsTo('GET /v1/consent')).toHaveLength(2)
  expect(screen.getByText(/^Tracking is paused\. The extension/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Resume tracking' })).toBeTruthy()
  expect(screen.getByText(/No active consent/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull()
})

test('a withdrawal that succeeded shows no consent even when the consent reload fails', async () => {
  route('GET /v1/settings', json({ ...baseSettings, trackingPaused: false }))
  route('GET /v1/consent', json({ active: activeConsent }), problem(500, 'INTERNAL', 'db down'))
  route('DELETE /v1/consent', json({ ...baseSettings, trackingPaused: true, archiveGeneration: 987655 }))
  render(<PrivacyPage user={user} onItemsChanged={vi.fn()} />)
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
