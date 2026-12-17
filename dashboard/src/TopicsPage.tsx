// The Topics view: the list of topics and one topic's page (BAC-61 R-1 to R-6, R-16, R-17;
// BAC-93 R-17 to R-20: the list as shelves, the topic page as cards).
// Topic names and item titles live only in this component's state (R-15). The page is keyed by
// the account in App, so an account change unmounts it; unmounting also drops every pending answer.
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import type { User } from './firebase'
import { ArrowLeftIcon } from './icons'
import { ItemCard } from './ItemCard'
import { previewFor } from './preview'
import type { SearchResult } from './search'
import { SummaryPanel } from './SummaryPanel'
import { countText, TopicShelf, UPDATING, type ShelfState } from './TopicShelf'
import { listTopics, loadTopicItems, SHELF_SIZE, topicsMessage, type Topic } from './topics'

export type TopicsUser = Pick<User, 'uid' | 'getIdToken'>

const EMPTY_LIST = 'No topics yet. Topics appear once enough items have been captured and grouped; this can take a few minutes.'
const START_AGAIN = 'Start again from the topic list to see more.'

// BAC-93 R-18: shelves load at most this many at a time, so a long list doesn't flood the API.
export const MAX_SHELF_REQUESTS = 3

export function TopicsPage({ user }: { user: TopicsUser }) {
  const [topics, setTopics] = useState<Topic[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState<Topic | null>(null)
  const [items, setItems] = useState<SearchResult[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [itemsLoading, setItemsLoading] = useState(false)
  const [itemsMessage, setItemsMessage] = useState('')
  // Raised on every request, on leaving a topic and on unmount; an answer for an older value is
  // dropped (R-4, R-16), and a drop never decides what the page shows or whether it is busy.
  const listRequest = useRef(0)
  const itemsRequest = useRef(0)
  // BAC-93 R-18: one state per shelf. `shelfEpoch` is raised whenever the shelves start over (a new
  // list, opening a topic, unmount); `shelfRequest` counts per topic, so Try again drops the older
  // answer. Both together decide whether an answer still applies. `shelfActive` counts every request
  // still open, from any round, so the limit holds even when the shelves start over mid-flight.
  // The count lives in this mount, so unmounting aborts the open requests through `shelfAbort`;
  // otherwise leaving the page and coming back would let a new mount open 3 more.
  const [shelves, setShelves] = useState<Record<string, ShelfState>>({})
  const shelfEpoch = useRef(0)
  const shelfRequest = useRef(new Map<string, number>())
  const shelfQueue = useRef<string[]>([])
  const shelfActive = useRef(0)
  const shelfAbort = useRef(new AbortController())
  // BAC-93 R-23: where keyboard focus goes after the view changes, since the button that was
  // pressed is gone. Opening a topic focuses its heading; Back focuses that topic's "Open topic".
  const topicHeading = useRef<HTMLHeadingElement>(null)
  const [returnTo, setReturnTo] = useState<string | null>(null)

  function resetShelves() {
    shelfEpoch.current += 1
    shelfQueue.current = []
    setShelves({})
  }

  function queueShelves(topicIds: string[]) {
    shelfQueue.current.push(...topicIds)
    setShelves((current) => {
      const next = { ...current }
      for (const id of topicIds) next[id] = { status: 'loading' }
      return next
    })
    pumpShelves()
  }

  function pumpShelves() {
    while (shelfActive.current < MAX_SHELF_REQUESTS && shelfQueue.current.length > 0) {
      void loadShelf(shelfQueue.current.shift()!)
    }
  }

  async function loadShelf(topicId: string) {
    const epoch = shelfEpoch.current
    const request = (shelfRequest.current.get(topicId) ?? 0) + 1
    shelfRequest.current.set(topicId, request)
    const isCurrent = () => shelfEpoch.current === epoch && shelfRequest.current.get(topicId) === request
    shelfActive.current += 1
    try {
      const signal = shelfAbort.current.signal
      const page = await loadTopicItems(await user.getIdToken(), topicId, undefined, SHELF_SIZE, signal)
      if (isCurrent()) setShelves((current) => ({ ...current, [topicId]: { status: 'done', items: page.items } }))
    } catch {
      if (isCurrent()) setShelves((current) => ({ ...current, [topicId]: { status: 'error' } }))
    } finally {
      // Its answer may be dropped, but the request counted towards the limit until now (R-18).
      shelfActive.current -= 1
      pumpShelves()
    }
  }

  // The state starts as loading, so the first request sets nothing before its answer.
  function requestList() {
    const request = ++listRequest.current
    const isCurrent = () => listRequest.current === request
    void user.getIdToken()
      .then((token) => listTopics(token))
      .then((result) => {
        if (!isCurrent()) return
        setTopics(result)
        // R-23 "only once": the focus target outlives this load only if its shelf is in it.
        setReturnTo((id) => (result.some((topic) => topic.id === id) ? id : null))
        setLoading(false)
        resetShelves()
        queueShelves(result.map((topic) => topic.id))
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        setReturnTo(null)
        setTopics([])
        setMessage(topicsMessage(error))
        setLoading(false)
      })
  }

  function loadList() {
    setLoading(true)
    setMessage('')
    requestList()
  }

  useEffect(() => {
    // A new controller per mount: StrictMode runs this cleanup and then the effect again.
    shelfAbort.current = new AbortController()
    requestList()
    return () => {
      listRequest.current += 1
      itemsRequest.current += 1
      shelfEpoch.current += 1
      shelfQueue.current = []
      shelfAbort.current.abort()
    }
    // The page is keyed by account in App, so `user` never changes while it is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // R-6: a first page (no cursor) replaces the items, Load more appends and skips shown ids.
  async function loadItems(topicId: string, cursor?: string) {
    const request = ++itemsRequest.current
    const isCurrent = () => itemsRequest.current === request
    setItemsLoading(true)
    setItemsMessage('')
    try {
      const page = await loadTopicItems(await user.getIdToken(), topicId, cursor)
      if (!isCurrent()) return
      setItems((shown) => {
        if (cursor === undefined) return page.items
        const seen = new Set(shown.map((item) => item.id))
        return [...shown, ...page.items.filter((item) => !seen.has(item.id))]
      })
      setNextCursor(page.nextCursor ?? null)
    } catch (error) {
      if (!isCurrent()) return
      if (cursor !== undefined && error instanceof ApiError && error.status === 422) {
        // The cursor won't be accepted again: keep what is shown and hide Load more.
        setItemsMessage(START_AGAIN)
        setNextCursor(null)
      } else {
        setItemsMessage(topicsMessage(error))
      }
    } finally {
      if (isCurrent()) setItemsLoading(false)
    }
  }

  useEffect(() => {
    if (selected) topicHeading.current?.focus()
  }, [selected])

  function openTopic(topic: Topic) {
    resetShelves()
    setReturnTo(null)
    setSelected(topic)
    setItems([])
    setNextCursor(null)
    void loadItems(topic.id)
  }

  function backToTopics() {
    itemsRequest.current += 1
    if (selected) setReturnTo(selected.id)
    setSelected(null)
    setItems([])
    setNextCursor(null)
    setItemsLoading(false)
    setItemsMessage('')
    setTopics([])
    loadList()
  }

  if (selected) {
    return (
      <section className="topic-page">
        <button type="button" className="text-button back-button" onClick={backToTopics}><ArrowLeftIcon size={18} />Back to topics</button>
        <h2 ref={topicHeading} tabIndex={-1} className="topic-name-heading">{selected.name ?? UPDATING}</h2>
        <p className="page-sub">{countText(selected.itemCount)}</p>
        {selected.isStale && <p className="notice">This topic is being updated. Its items and summary may change.</p>}
        <SummaryPanel key={selected.id} user={user} topicId={selected.id} topicStale={selected.isStale} />
        <h3 className="topic-items-heading">Items in this topic</h3>
        {itemsLoading && <p role="status">Loading the items…</p>}
        {itemsMessage && <p role="alert">{itemsMessage}</p>}
        {!itemsLoading && !itemsMessage && items.length === 0 && <p>No items in this topic.</p>}
        {/* BAC-93 R-20: the card grid with h4 titles and the Open link only (no More menu, no delete). */}
        <ul className="items card-grid" aria-busy={itemsLoading || undefined}>
          {items.map((item) => <ItemCard key={item.id} item={item} preview={previewFor(item)} titleLevel="h4" showDate />)}
        </ul>
        {nextCursor && <button className="secondary" disabled={itemsLoading} onClick={() => void loadItems(selected.id, nextCursor)}>Load more</button>}
      </section>
    )
  }

  const total = topics.reduce((sum, topic) => sum + topic.itemCount, 0)
  return (
    <section className="topic-list">
      {!loading && !message && topics.length > 0 && (
        <p className="page-sub topics-count">{linksText(total)} in {topics.length === 1 ? '1 topic' : `${topics.length} topics`}, grouped automatically.</p>
      )}
      {loading && <p role="status">Loading your topics…</p>}
      {message && <p role="alert">{message}</p>}
      {!loading && !message && topics.length === 0 && <p>{EMPTY_LIST}</p>}
      <ul className="items topics shelves" aria-busy={loading || undefined}>
        {topics.map((topic) => (
          <li key={topic.id}>
            <TopicShelf topic={topic} shelf={shelves[topic.id]} focusOpen={topic.id === returnTo} onFocused={() => setReturnTo(null)} onOpen={openTopic} onRetry={(id) => queueShelves([id])} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const linksText = (count: number) => (count === 1 ? '1 link' : `${count} links`)
