import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { TopicsPage, type TopicsUser } from './TopicsPage'

type Pending = { url: string; method: string; init: RequestInit; resolve: (response: Response) => void }

// Summary requests are answered at once (404: no summary) and are not queued, so the numbered
// requests below are only the topic list and the items; SummaryPanel.test.tsx covers the summary.
// BAC-93: shelf requests (limit=4) are answered at once with no items and not queued either;
// the shelf tests at the end use `stubShelves`, which queues them.
function stubFetch() {
  const requests: Pending[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => url.includes('/summary')
    ? Promise.resolve(problem(404, 'NOT_FOUND'))
    : url.includes('limit=4')
    ? Promise.resolve(Response.json({ items: [] }))
    : new Promise<Response>((resolve) => requests.push({ url, method: init.method ?? 'GET', init, resolve }))))
  return requests
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const user = (uid = 'u1'): TopicsUser => ({ uid, getIdToken: async () => `token-${uid}` })
const topic = (id: string, extra: object = {}) => ({ id, name: `Topic ${id}`, itemCount: 3, isStale: false, hasSummary: false, updatedAt: '2026-11-28T10:00:00Z', ...extra })
const item = (id: string, extra: object = {}) => ({ id, title: `Item ${id}`, platform: 'YOUTUBE', sourceUrl: `https://example.test/${id}`, capturedAt: '2026-11-08T12:00:00Z', ...extra })
const problem = (status: number, code: string) => new Response(JSON.stringify({ code, title: 'MARKER', detail: 'MARKER' }), { status, headers: { 'Content-Type': 'application/problem+json' } })

async function answer(requests: Pending[], index: number, response: Response) {
  await waitFor(() => expect(requests.length).toBeGreaterThan(index))
  await act(async () => requests[index].resolve(response))
}

async function showTopics(topics: object[]) {
  const requests = stubFetch()
  render(<TopicsPage user={user()} />)
  await answer(requests, 0, Response.json({ topics }))
  return requests
}

test('R-2: rows show name, "3 items", "1 item", "Being updated", the summary state and "Updating…" for a null name; server order is kept', async () => {
  await showTopics([
    topic('small', { name: 'Small first', itemCount: 1, hasSummary: true }),
    topic('big', { name: 'Big second', itemCount: 30, isStale: true }),
    topic('none', { name: null }),
  ])
  const rows = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))
  expect(rows).toEqual(['Open topic Small first', 'Open topic Big second', 'Open topic Updating…'])
  const [small, big, none] = screen.getAllByRole('listitem')
  expect(small.textContent).toContain('Small first')
  expect(small.textContent).toContain('1 item')
  expect(small.textContent).not.toContain('1 items')
  expect(small.textContent).toContain('Summary available')
  expect(small.textContent).not.toContain('Being updated')
  expect(big.textContent).toContain('30 items')
  expect(big.textContent).toContain('Being updated')
  expect(big.textContent).toContain('No summary yet')
  expect(none.textContent).toContain('Updating…')
})

test('R-14: topic names and item titles with markup render as literal text', async () => {
  const markup = '<img src=x onerror=alert(1)>'
  const requests = await showTopics([topic('a', { name: markup })])
  expect(screen.getByText(markup)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: `Open topic ${markup}` }))
  await answer(requests, 1, Response.json({ items: [item('i', { title: markup })] }))
  expect(screen.getAllByText(markup).length).toBe(2)
  expect(document.querySelector('img')).toBeNull()
})

test('R-3: loading status, then the empty text for no topics', async () => {
  const requests = stubFetch()
  render(<TopicsPage user={user()} />)
  expect(screen.getByRole('status').textContent).toBe('Loading your topics…')
  await answer(requests, 0, Response.json({ topics: [] }))
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText(/^No topics yet\./)).toBeTruthy()
})

test.each([
  ['503 UNAVAILABLE', () => problem(503, 'UNAVAILABLE'), 'Topics aren\'t available right now.'],
  ['404', () => problem(404, 'NOT_FOUND'), 'Topics aren\'t available yet.'],
  ['422', () => problem(422, 'VALIDATION_FAILED'), 'Topics aren\'t available yet.'],
  ['429', () => problem(429, 'RATE_LIMITED'), 'Too many requests. Try again in a minute.'],
  ['a guard failure', () => Response.json({ topics: [{ id: 5 }] }), 'The server returned an unexpected result.'],
])('R-3: %s shows its message and never a problem title or detail', async (_name, response, text) => {
  const requests = stubFetch()
  render(<TopicsPage user={user()} />)
  await answer(requests, 0, response())
  expect(screen.getByRole('alert').textContent).toBe(text)
})

test('R-3: a network failure shows the network message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  render(<TopicsPage user={user()} />)
  expect((await screen.findByRole('alert')).textContent).toBe('Could not reach the API server.')
})

test('R-4, R-16: an older list request, a request from another account and one after leaving are dropped', async () => {
  // Older request: StrictMode starts the load twice; only the second answer counts.
  const requests = stubFetch()
  render(<StrictMode><TopicsPage user={user()} /></StrictMode>)
  await waitFor(() => expect(requests).toHaveLength(2))
  await act(async () => requests[1].resolve(Response.json({ topics: [topic('new', { name: 'Newer answer' })] })))
  await act(async () => requests[0].resolve(Response.json({ topics: [topic('old', { name: 'Older answer' })] })))
  expect(screen.getByText('Newer answer')).toBeTruthy()
  expect(screen.queryByText('Older answer')).toBeNull()
  cleanup()

  // Another account: App keys the page by uid, so the first page unmounts.
  const second = stubFetch()
  const { rerender } = render(<TopicsPage key="a" user={user('a')} />)
  await waitFor(() => expect(second).toHaveLength(1))
  rerender(<TopicsPage key="b" user={user('b')} />)
  await waitFor(() => expect(second).toHaveLength(2))
  await act(async () => second[1].resolve(Response.json({ topics: [topic('b', { name: 'Account B' })] })))
  await act(async () => second[0].resolve(Response.json({ topics: [topic('a', { name: 'Account A' })] })))
  expect(screen.getByText('Account B')).toBeTruthy()
  expect(screen.queryByText('Account A')).toBeNull()
  cleanup()

  // Left the view: the answer arrives after unmount and nothing breaks.
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const third = stubFetch()
  const view = render(<TopicsPage user={user()} />)
  await waitFor(() => expect(third).toHaveLength(1))
  view.unmount()
  await act(async () => third[0].resolve(Response.json({ topics: [topic('x', { name: 'After leaving' })] })))
  expect(screen.queryByText('After leaving')).toBeNull()
  expect(errors).not.toHaveBeenCalled()
})

test('R-5: opening a topic shows its heading, count, stale notice and Back, requests its items; Back reloads the list', async () => {
  const requests = await showTopics([topic('abc', { name: 'Rust', itemCount: 2, isStale: true })])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Rust' }))
  expect(screen.getByRole('heading', { level: 2, name: 'Rust' })).toBeTruthy()
  expect(screen.getByText('2 items')).toBeTruthy()
  expect(screen.getByText('This topic is being updated. Its items and summary may change.')).toBeTruthy()
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].url).toBe('/v1/items?topicId=abc&limit=25')
  expect(requests[1].init.cache).toBe('no-store')
  await answer(requests, 1, Response.json({ items: [item('i1')] }))
  expect(screen.getByText('Item i1')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(requests[2].url).toBe('/v1/topics')
  expect(screen.getByRole('status').textContent).toBe('Loading your topics…')
  await answer(requests, 2, Response.json({ topics: [topic('abc', { name: 'Rust' })] }))
  expect(screen.getByRole('button', { name: 'Open topic Rust' })).toBeTruthy()
})

test('R-6: Load more appends and skips a duplicate id; a null cursor shows no button', async () => {
  const requests = await showTopics([topic('abc')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  await answer(requests, 1, Response.json({ items: [item('i1'), item('i2')], nextCursor: 'c1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(requests[2].url).toBe('/v1/items?topicId=abc&limit=25&cursor=c1')
  await answer(requests, 2, Response.json({ items: [item('i2'), item('i3')], nextCursor: null }))
  expect(screen.getByRole('heading', { level: 3, name: 'Items in this topic' })).toBeTruthy()
  expect(screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)).toEqual(['Item i1', 'Item i2', 'Item i3'])
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
})

test('R-6: a 422 on Load more keeps the items, shows "Start again" and hides Load more', async () => {
  const requests = await showTopics([topic('abc')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  await answer(requests, 1, Response.json({ items: [item('i1')], nextCursor: 'c1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  await answer(requests, 2, problem(422, 'VALIDATION_FAILED'))
  expect(screen.getByRole('alert').textContent).toBe('Start again from the topic list to see more.')
  expect(screen.getByText('Item i1')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
})

test('R-6: an empty page shows "No items in this topic."; a 422 on the first page shows "Topics aren\'t available yet."', async () => {
  const requests = await showTopics([topic('abc')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  expect(screen.getByText('Loading the items…')).toBeTruthy()
  await answer(requests, 1, Response.json({ items: [] }))
  expect(screen.getByText('No items in this topic.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await answer(requests, 2, Response.json({ topics: [topic('abc')] }))
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  await answer(requests, 3, problem(422, 'VALIDATION_FAILED'))
  expect(screen.getByRole('alert').textContent).toBe('Topics aren\'t available yet.')
  expect(screen.queryByText('No items in this topic.')).toBeNull()
})

test('R-16: an items answer for a topic the user left is dropped', async () => {
  const requests = await showTopics([topic('a'), topic('b')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic a' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await answer(requests, 2, Response.json({ topics: [topic('a'), topic('b')] }))
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic b' }))
  await answer(requests, 3, Response.json({ items: [item('b1', { title: 'From B' })] }))
  await act(async () => requests[1].resolve(Response.json({ items: [item('a1', { title: 'From A' })] })))
  expect(screen.getByText('From B')).toBeTruthy()
  expect(screen.queryByText('From A')).toBeNull()
  expect(screen.queryByText('Loading the items…')).toBeNull()
})

test('R-6, R-14: topic-page rows have no Delete button; a javascript: sourceUrl gives no link and a web URL does', async () => {
  const requests = await showTopics([topic('abc')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  await answer(requests, 1, Response.json({ items: [item('i1'), item('i2', { sourceUrl: 'javascript:alert(1)' })] }))
  expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull()
  const links = screen.getAllByRole('link', { name: 'Open source' })
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')
})

test('R-7: an items failure does not hide the summary panel', async () => {
  const requests = await showTopics([topic('abc')])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic abc' }))
  await answer(requests, 1, problem(503, 'UNAVAILABLE'))
  expect(screen.getByRole('alert').textContent).toBe('Topics aren\'t available right now.')
  expect(await screen.findByText('No summary yet for this topic.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Generate summary' })).toBeTruthy()
})

test('R-4: Back to topics hides the old rows while the list reloads, so only the fresh list can be clicked', async () => {
  const requests = await showTopics([topic('old', { name: 'Old row' })])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Old row' }))
  await answer(requests, 1, Response.json({ items: [] }))
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(screen.queryByRole('button', { name: 'Open topic Old row' })).toBeNull()
  expect(screen.getByText('Loading your topics…')).toBeTruthy()
  await answer(requests, 2, Response.json({ topics: [topic('new', { name: 'Fresh row' })] }))
  expect(screen.getByRole('button', { name: 'Open topic Fresh row' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Open topic Old row' })).toBeNull()
})

// BAC-93 PR 4: shelves. Here shelf requests are queued too, so a test decides when each is answered.
function stubShelves() {
  const requests: Pending[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => url.includes('/summary')
    ? Promise.resolve(problem(404, 'NOT_FOUND'))
    : new Promise<Response>((resolve) => requests.push({ url, method: init.method ?? 'GET', init, resolve }))))
  return requests
}

const shelfRequests = (requests: Pending[]) => requests.filter((request) => request.url.includes('limit=4'))
const openShelfRequests = (requests: Pending[]) => shelfRequests(requests).filter((request) => !answered.has(request))
const answered = new Set<Pending>()

async function answerShelf(request: Pending, response: Response) {
  answered.add(request)
  await act(async () => request.resolve(response))
}

async function showShelves(topics: object[]) {
  const requests = stubShelves()
  render(<TopicsPage user={user()} />)
  await answer(requests, 0, Response.json({ topics }))
  return requests
}

test('BAC-93 R-17: the list says how many links in how many topics; one labelled section per topic in server order', async () => {
  await showShelves([topic('a', { name: 'Rust', itemCount: 9 }), topic('b', { name: null, itemCount: 4 })])
  expect(screen.getByText('13 links in 2 topics, grouped automatically.')).toBeTruthy()
  const headings = screen.getAllByRole('heading', { level: 2 })
  expect(headings.map((heading) => heading.textContent)).toEqual(['Rust', 'Updating…'])
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-labelledby'))).toEqual(headings.map((heading) => heading.id))
  expect(screen.getByRole('button', { name: 'Open topic Updating…' })).toBeTruthy()
})

test('BAC-93 R-18: shelves ask for 4 items, uncached, and no more than 3 at a time', async () => {
  const requests = await showShelves(['a', 'b', 'c', 'd', 'e'].map((id) => topic(id)))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(3))
  expect(shelfRequests(requests).map((request) => request.url)).toEqual([
    '/v1/items?topicId=a&limit=4', '/v1/items?topicId=b&limit=4', '/v1/items?topicId=c&limit=4',
  ])
  expect(shelfRequests(requests)[0].init.cache).toBe('no-store')

  await answerShelf(shelfRequests(requests)[1], Response.json({ items: [] }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(4))
  expect(openShelfRequests(requests)).toHaveLength(3)
  for (const request of openShelfRequests(requests)) await answerShelf(request, Response.json({ items: [] }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(5))
})

test('BAC-93 R-18: requests from before the shelves start over still count, so no more than 3 are open at once', async () => {
  const requests = await showShelves(['a', 'b', 'c', 'd'].map((id) => topic(id)))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(3))

  // Open a topic and come straight back while the first three shelf requests are still open.
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Topic a' }))
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await waitFor(() => expect(requests.filter((request) => request.url === '/v1/topics')).toHaveLength(2))
  const relist = requests.filter((request) => request.url === '/v1/topics')[1]
  await act(async () => relist.resolve(Response.json({ topics: ['a', 'b', 'c', 'd'].map((id) => topic(id)) })))
  expect(openShelfRequests(requests)).toHaveLength(3)

  // Each old answer (dropped) frees one place for the new round.
  await answerShelf(shelfRequests(requests)[0], Response.json({ items: [] }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(4))
  expect(openShelfRequests(requests)).toHaveLength(3)
  for (const request of openShelfRequests(requests).slice(0, 2)) await answerShelf(request, Response.json({ items: [] }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(6))
  expect(openShelfRequests(requests)).toHaveLength(3)
})

test('BAC-93 R-18, R-19: a shelf shows hidden skeletons, then up to 4 tiles that link to the source by title', async () => {
  const requests = await showShelves([topic('a')])
  const shelf = screen.getByRole('region', { name: 'Topic a' })
  expect(shelf.querySelector('[aria-hidden="true"].tile-row')).not.toBeNull()
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(1))

  await answerShelf(shelfRequests(requests)[0], Response.json({ items: [
    item('i1', { title: 'First tile' }), item('i2', { title: 'Bad link', sourceUrl: 'javascript:alert(1)' }),
    item('i3'), item('i4'), item('i5', { title: 'Fifth is cut' }),
  ] }))
  const link = screen.getByRole('link', { name: 'First tile' })
  expect(link.getAttribute('href')).toBe('https://example.test/i1')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(screen.getByText('Bad link').closest('a')).toBeNull()
  expect(screen.queryByText('Fifth is cut')).toBeNull()
  expect(screen.getAllByRole('link')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: /^Delete|^More actions/ })).toBeNull()
})

test('BAC-93 R-18: a failed shelf says so with Try again; the others still load; the retried answer wins', async () => {
  const requests = await showShelves([topic('a', { name: 'Broken' }), topic('b', { name: 'Fine' })])
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(2))
  const [first, second] = shelfRequests(requests)
  await answerShelf(first, problem(503, 'UNAVAILABLE'))
  await answerShelf(second, Response.json({ items: [item('b1', { title: 'Fine tile' })] }))

  expect(screen.getByRole('region', { name: 'Broken' }).textContent).toContain('Couldn\'t load these items.')
  expect(screen.getByRole('link', { name: 'Fine tile' })).toBeTruthy()
  expect(screen.queryByText(/MARKER/)).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Try again: Broken' }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(3))
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Fine' }))
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await waitFor(() => expect(requests.filter((request) => request.url === '/v1/topics')).toHaveLength(2))
  const relist = requests.filter((request) => request.url === '/v1/topics')[1]
  await act(async () => relist.resolve(Response.json({ topics: [topic('a', { name: 'Broken' })] })))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(4))

  // The retry from before leaving answers late: dropped. The new list's request answers: shown.
  await answerShelf(shelfRequests(requests)[2], Response.json({ items: [item('late', { title: 'Late answer' })] }))
  await answerShelf(shelfRequests(requests)[3], Response.json({ items: [item('a1', { title: 'Fresh answer' })] }))
  expect(screen.queryByText('Late answer')).toBeNull()
  expect(screen.getByRole('link', { name: 'Fresh answer' })).toBeTruthy()
})

test('BAC-93 R-18: unmounting aborts the open shelf requests, so a new mount cannot raise the limit', async () => {
  const requests = stubShelves()
  const view = render(<TopicsPage user={user()} />)
  await answer(requests, 0, Response.json({ topics: ['a', 'b', 'c', 'd'].map((id) => topic(id)) }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(3))
  expect(shelfRequests(requests).map((request) => request.init.signal?.aborted)).toEqual([false, false, false])
  view.unmount()
  expect(shelfRequests(requests).map((request) => request.init.signal?.aborted)).toEqual([true, true, true])
})

test('BAC-93 R-18: shelf answers after unmount are dropped without errors', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const requests = stubShelves()
  const view = render(<TopicsPage user={user()} />)
  await answer(requests, 0, Response.json({ topics: [topic('a')] }))
  await waitFor(() => expect(shelfRequests(requests)).toHaveLength(1))
  view.unmount()
  await answerShelf(shelfRequests(requests)[0], Response.json({ items: [item('x', { title: 'After leaving' })] }))
  expect(screen.queryByText('After leaving')).toBeNull()
  expect(errors).not.toHaveBeenCalled()
})

test('BAC-93 R-20: the topic page shows the items as cards with h4 titles, Open only, and a Back text button', async () => {
  const requests = await showTopics([topic('abc', { name: 'Rust' })])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Rust' }))
  await answer(requests, 1, Response.json({ items: [item('i1', { title: 'Card one' })] }))
  expect(screen.getByRole('heading', { level: 4, name: 'Card one' }).closest('.card')).not.toBeNull()
  expect(screen.getByRole('link', { name: 'Open source' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^More actions/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Back to topics' }).className).toContain('text-button')
})

test('BAC-93 R-23: opening a topic focuses its heading; Back focuses that topic\'s Open topic once the list is back', async () => {
  const requests = await showTopics([topic('a', { name: 'First' }), topic('b', { name: 'Second' })])
  const open = screen.getByRole('button', { name: 'Open topic Second' })
  open.focus()
  fireEvent.click(open)
  const heading = screen.getByRole('heading', { level: 2, name: 'Second' })
  expect(document.activeElement).toBe(heading)
  expect(heading.getAttribute('tabindex')).toBe('-1')
  await answer(requests, 1, Response.json({ items: [] }))

  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await answer(requests, 2, Response.json({ topics: [topic('a', { name: 'First' }), topic('b', { name: 'Second' })] }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open topic Second' }))

  // Only once: a later list load (Try again, a new visit) leaves focus alone.
  screen.getByRole('button', { name: 'Open topic First' }).focus()
  await act(async () => undefined)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open topic First' }))
})

test('BAC-93 R-23: the shelf dot is inside the heading, hidden, so a wrapping name keeps it on its first line', async () => {
  await showTopics([topic('a', { name: 'A long topic name' })])
  const heading = screen.getByRole('heading', { level: 2, name: 'A long topic name' })
  const dot = heading.querySelector('.shelf-dot')
  expect(dot?.getAttribute('aria-hidden')).toBe('true')
  expect(heading.textContent).toBe('A long topic name')
})

test.each([
  ['no longer lists the topic', () => Response.json({ topics: [topic('a', { name: 'First' })] })],
  ['fails', () => problem(500, 'INTERNAL')],
])('BAC-93 R-23: when the list after Back %s, focus is not moved (review #172)', async (_name, response) => {
  const requests = await showTopics([topic('a', { name: 'First' }), topic('b', { name: 'Second' })])
  fireEvent.click(screen.getByRole('button', { name: 'Open topic Second' }))
  await answer(requests, 1, Response.json({ items: [] }))
  fireEvent.click(screen.getByRole('button', { name: 'Back to topics' }))
  await answer(requests, 2, response())
  expect(document.activeElement?.getAttribute('aria-label')).not.toBe('Open topic Second')
})
