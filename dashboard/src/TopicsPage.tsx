// The Topics view: the list of topics and one topic's page (BAC-61 R-1 to R-6, R-16, R-17).
// Topic names and item titles live only in this component's state (R-15). The page is keyed by
// the account in App, so an account change unmounts it; unmounting also drops every pending answer.
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import type { User } from './firebase'
import { ItemRow } from './ItemRow'
import type { SearchResult } from './search'
import { SummaryPanel } from './SummaryPanel'
import { listTopics, loadTopicItems, topicsMessage, type Topic } from './topics'

export type TopicsUser = Pick<User, 'uid' | 'getIdToken'>

const UPDATING = 'Updating…'
const EMPTY_LIST = 'No topics yet. Topics appear once enough items have been captured and grouped; this can take a few minutes.'
const START_AGAIN = 'Start again from the topic list to see more.'

const countText = (count: number) => (count === 1 ? '1 item' : `${count} items`)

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

  // The state starts as loading, so the first request sets nothing before its answer.
  function requestList() {
    const request = ++listRequest.current
    const isCurrent = () => listRequest.current === request
    void user.getIdToken()
      .then((token) => listTopics(token))
      .then((result) => { if (isCurrent()) { setTopics(result); setLoading(false) } })
      .catch((error: unknown) => {
        if (!isCurrent()) return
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
    requestList()
    return () => {
      listRequest.current += 1
      itemsRequest.current += 1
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

  function openTopic(topic: Topic) {
    setSelected(topic)
    setItems([])
    setNextCursor(null)
    void loadItems(topic.id)
  }

  function backToTopics() {
    itemsRequest.current += 1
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
        <button className="secondary" onClick={backToTopics}>Back to topics</button>
        <h2>{selected.name ?? UPDATING}</h2>
        <p>{countText(selected.itemCount)}</p>
        {selected.isStale && <p className="notice">This topic is being updated. Its items and summary may change.</p>}
        <SummaryPanel key={selected.id} user={user} topicId={selected.id} topicStale={selected.isStale} />
        <h3>Items in this topic</h3>
        {itemsLoading && <p role="status">Loading the items…</p>}
        {itemsMessage && <p role="alert">{itemsMessage}</p>}
        {!itemsLoading && !itemsMessage && items.length === 0 && <p>No items in this topic.</p>}
        <ul className="items" aria-busy={itemsLoading || undefined}>
          {items.map((item) => <ItemRow key={item.id} item={item} titleLevel="h4" />)}
        </ul>
        {nextCursor && <button className="secondary" disabled={itemsLoading} onClick={() => void loadItems(selected.id, nextCursor)}>Load more</button>}
      </section>
    )
  }

  return (
    <section>
      {loading && <p role="status">Loading your topics…</p>}
      {message && <p role="alert">{message}</p>}
      {!loading && !message && topics.length === 0 && <p>{EMPTY_LIST}</p>}
      <ul className="items topics" aria-busy={loading || undefined}>
        {topics.map((topic) => (
          <li key={topic.id}>
            <button className="topic-row" aria-label={`Open topic ${topic.name ?? UPDATING}`} aria-describedby={`topic-${topic.id}-details`} onClick={() => openTopic(topic)}>
              <span className="topic-name">{topic.name ?? UPDATING}</span>
              <span id={`topic-${topic.id}-details`} className="topic-details">
                <span>{countText(topic.itemCount)}</span>
                {topic.isStale && <span className="badge">Being updated</span>}
                <span className="badge">{topic.hasSummary ? 'Summary available' : 'No summary yet'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
