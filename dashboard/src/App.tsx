import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, messageFor } from './api'
import { AppBar, type View } from './AppBar'
import { ConfirmDialog } from './ConfirmDialog'
import {
  auth,
  firebaseConfigured,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from './firebase'
import { FilterChips, type KindFilter } from './FilterChips'
import { groupByDay } from './groupByDay'
import { ItemCard } from './ItemCard'
import { ItemListRow } from './ItemListRow'
import { loadItems, type CapturedItem } from './items'
import { loadLibraryView, saveLibraryView, type LibraryView } from './libraryView'
import { BACKUP_NOTE, PrivacyPage } from './PrivacyPage'
import { previewFor, type Preview, type PreviewKind } from './preview'
import { deleteItem } from './privacy'
import { DEFAULT_SEARCH_MODE, searchItems, type SearchMode, type SearchResult } from './search'
import { SearchForm } from './SearchForm'
import { SkeletonCards, SkeletonRows } from './Skeleton'
import { TopicsPage } from './TopicsPage'
import { ViewToggle } from './ViewToggle'

/** A search's text and mode; Load more and a re-run use the mode of the search they continue. */
interface SearchQuery {
  text: string
  mode: SearchMode
}

interface ShownSearch extends SearchQuery {
  items: SearchResult[]
  nextCursor: string | null
}

const UNAVAILABLE_MESSAGE = 'Search isn\'t available right now. Your items are still listed.'
const NO_KEYWORD_MATCH = 'No item contains these words. Try other words, or Semantic search to search by meaning.'
// The text is already 1 to 500 characters (R-2, maxLength), so a first-page 422 in these modes is
// BAC-55 R-20's fixed answer above its candidate cap; the dashboard has no date range to narrow it.
const CANDIDATE_CAP_MESSAGE = 'Too many items for Hybrid or Keyword search. Choose Semantic.'
const SLOW_SEARCH_MS = 1000

function App() {
  const [user, setUser] = useState<User | null>(null)
  // BAC-93 R-26: false until Firebase says who is signed in, so a reload doesn't flash the sign-in page.
  const [authReady, setAuthReady] = useState(false)
  const [view, setView] = useState<View>('library')
  const [items, setItems] = useState<CapturedItem[]>([])
  // BAC-95 R-1: the cursor of the library's next page; null when every item is loaded.
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreAlert, setMoreAlert] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [toDelete, setToDelete] = useState<CapturedItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [rowStatus, setRowStatus] = useState('')
  const [rowAlert, setRowAlert] = useState('')
  // Kept apart from `message`, which every auth change clears; cleared at the next sign-in (R-29).
  const [notice, setNotice] = useState('')
  // BAC-60: the search text lives only in this state, never in the URL or storage (R-8).
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState<SearchMode>(DEFAULT_SEARCH_MODE)
  const [search, setSearch] = useState<ShownSearch | null>(null)
  const [searching, setSearching] = useState(false)
  const [slowSearch, setSlowSearch] = useState(false)
  const [searchAlert, setSearchAlert] = useState('')
  // BAC-93 R-15: kept through list reloads (a delete reloads the list); reset on account change.
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  // BAC-93 R-12: a device preference, read once and kept across accounts.
  const [libraryView, setLibraryView] = useState<LibraryView>(loadLibraryView)
  const slowTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The search on screen and the first-page search in flight, read after an awaited delete (R-10).
  const shownQuery = useRef<SearchQuery | null>(null)
  const pendingQuery = useRef<SearchQuery | null>(null)
  // Raised on every account change, every list request and every search request or end of
  // search; an answer for an older value is dropped (BAC-59 R-1, BAC-60 R-6).
  const generation = useRef(0)
  const account = useRef(0)
  // True from the start of a list request until its answer is applied. A search that supersedes
  // the request leaves it true, so the list is reloaded when the search fails or ends (R-6).
  // A ref, not `loading`, so code after an await reads the current value.
  const listStale = useRef(false)
  // BAC-95: pages shown since the last list load (R-6), and the latest Load more request, so only
  // it ends the busy state (R-4).
  const pagesShown = useRef(1)
  const moreRequest = useRef(0)
  // BAC-95 R-5: an account change or a new first page ends a Load more still in flight, so the
  // new list's button isn't held disabled by the old request (whose answer is dropped anyway).
  const endLoadMore = useCallback(() => {
    moreRequest.current += 1
    setLoadingMore(false)
  }, [])

  // BAC-93 R-7, R-13, R-15: previews, kind counts and day groups, derived from the loaded items.
  const previews = useMemo(() => {
    const map = new Map<string, Preview>()
    for (const item of [...items, ...(search?.items ?? [])]) if (!map.has(item.id)) map.set(item.id, previewFor(item))
    return map
  }, [items, search])
  const kindCounts = useMemo(() => {
    const counts: Partial<Record<PreviewKind, number>> = {}
    for (const item of items) {
      const kind = previews.get(item.id)?.kind ?? 'generic'
      counts[kind] = (counts[kind] ?? 0) + 1
    }
    return counts
  }, [items, previews])
  const dayGroups = useMemo(() => groupByDay(
    kindFilter === 'all' ? items : items.filter((item) => previews.get(item.id)?.kind === kindFilter),
  ), [items, previews, kindFilter])

  const stopSearchBusy = useCallback(() => {
    clearTimeout(slowTimer.current)
    setSearching(false)
    setSlowSearch(false)
  }, [])

  // R-5, R-6: one way out of a search, so a superseded search never leaves the form busy.
  const endSearch = useCallback(() => {
    generation.current += 1
    shownQuery.current = null
    pendingQuery.current = null
    setSearch(null)
    stopSearchBusy()
  }, [stopSearchBusy])

  useEffect(() => () => clearTimeout(slowTimer.current), [])

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, (nextUser) => {
      endSearch()
      generation.current += 1
      account.current += 1
      setUser(nextUser)
      setAuthReady(true)
      setView('library')
      setItems([])
      setNextCursor(null)
      setMoreAlert('')
      pagesShown.current = 1
      endLoadMore()
      setMessage('')
      setToDelete(null)
      setDeleting(false)
      setRowStatus('')
      setRowAlert('')
      setDraft('')
      setMode(DEFAULT_SEARCH_MODE)
      setSearchAlert('')
      setKindFilter('all')
      listStale.current = false
      setLoading(Boolean(nextUser))
      if (nextUser) setNotice('')
    })
  }, [endSearch, endLoadMore])

  // A list reload supersedes any search still in flight: the shared counter drops its answer
  // (BAC-60 R-6) and its busy state ends here, so the form never stays disabled (R-5).
  const reloadItems = useCallback((forUser: User) => {
    const request = ++generation.current
    const isCurrent = () => generation.current === request
    listStale.current = true
    void forUser.getIdToken()
      .then((token) => {
        if (isCurrent()) {
          pendingQuery.current = null
          stopSearchBusy()
        }
        return loadItems(token)
      })
      .then((result) => {
        if (!isCurrent()) return
        listStale.current = false
        // BAC-95 R-5: a list load starts over at the first page.
        pagesShown.current = 1
        endLoadMore()
        setItems(result.items)
        setNextCursor(result.nextCursor)
        setMoreAlert('')
        setMessage('')
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        listStale.current = false
        setMessage(error instanceof Error ? error.message : 'Could not load captured items.')
      })
      .finally(() => { if (isCurrent()) setLoading(false) })
  }, [stopSearchBusy, endLoadMore])

  useEffect(() => {
    if (user) reloadItems(user)
  }, [user, reloadItems])

  // BAC-95 R-2 to R-4: append the next page, skipping ids already shown. A list load, search or
  // account change started meanwhile raises `generation`, and the answer is dropped.
  async function loadMore(forUser: User, cursor: string) {
    const at = generation.current
    const request = ++moreRequest.current
    setLoadingMore(true)
    setMoreAlert('')
    try {
      const page = await loadItems(await forUser.getIdToken(), cursor)
      if (generation.current !== at) return
      pagesShown.current += 1
      setItems((shown) => {
        const seen = new Set(shown.map((item) => item.id))
        return [...shown, ...page.items.filter((item) => !seen.has(item.id))]
      })
      setNextCursor(page.nextCursor)
    } catch (error) {
      if (generation.current === at) setMoreAlert(error instanceof Error ? error.message : 'Could not load captured items.')
    } finally {
      if (moreRequest.current === request) setLoadingMore(false)
    }
  }

  async function handleSignIn() {
    if (!auth) return
    setMessage('')
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch {
      setMessage('Sign-in failed. Check your details and try again.')
    }
  }

  // R-3 to R-6, R-9, R-11: a first page (no cursor) replaces the results, Load more appends.
  async function runSearch(forUser: User, text: string, searchMode: SearchMode, cursor?: string) {
    const request = ++generation.current
    const isCurrent = () => generation.current === request
    if (cursor === undefined) pendingQuery.current = { text, mode: searchMode }
    clearTimeout(slowTimer.current)
    setSearching(true)
    setSlowSearch(false)
    setSearchAlert('')
    slowTimer.current = setTimeout(() => { if (isCurrent()) setSlowSearch(true) }, SLOW_SEARCH_MS)
    try {
      const page = await searchItems(await forUser.getIdToken(), text, cursor, searchMode)
      if (!isCurrent()) return
      pendingQuery.current = null
      const nextCursor = page.nextCursor ?? null
      shownQuery.current = { text, mode: searchMode }
      setSearch((shown) => {
        if (cursor === undefined || !shown) return { text, mode: searchMode, items: page.items, nextCursor }
        const seen = new Set(shown.items.map((item) => item.id))
        return { text, mode: searchMode, items: [...shown.items, ...page.items.filter((item) => !seen.has(item.id))], nextCursor }
      })
    } catch (error) {
      if (!isCurrent()) return
      pendingQuery.current = null
      // A 503 without a problem body (Google Front End, cold start) means the same (R-11).
      if (error instanceof ApiError && (error.code === 'UNAVAILABLE' || error.status === 503)) {
        setSearchAlert(UNAVAILABLE_MESSAGE)
        endSearch()
        reloadItems(forUser)
        return
      }
      if (cursor !== undefined && error instanceof ApiError && error.status === 422) {
        setSearchAlert('Search again to see more results.')
        // The cursor won't be accepted again; hide Load more instead of repeating the 422 (R-9).
        setSearch((shown) => (shown ? { ...shown, nextCursor: null } : shown))
      } else if (cursor === undefined && searchMode !== 'SEMANTIC' && error instanceof ApiError && error.status === 422) {
        setSearchAlert(CANDIDATE_CAP_MESSAGE)
      } else {
        setSearchAlert(messageFor(error, { validation: 'Search text must be 1 to 500 characters.', badResponse: 'The server returned an unexpected result.' }))
      }
      // A list request this search superseded never applied its answer: reload it (R-6).
      if (listStale.current && shownQuery.current === null) reloadItems(forUser)
    } finally {
      if (isCurrent()) stopSearchBusy()
    }
  }

  // R-2, R-10: Clear (or a blank submit) returns to the list and reloads it.
  function handleClear() {
    setDraft('')
    setSearchAlert('')
    if (!user || !(search || searching)) return
    endSearch()
    reloadItems(user)
  }

  // Leaving the library for Privacy or Topics ends a shown search and reloads a list a search had superseded.
  function navigate(next: View) {
    if (next === 'library') setView('library')
    else leaveLibrary(next)
  }

  function leaveLibrary(next: View) {
    setSearchAlert('')
    if (search || searching) endSearch()
    if (user && listStale.current) reloadItems(user)
    setView(next)
  }

  // BAC-93 R-10: Copy link reports in the shared status and alert lines.
  function linkCopied(copied: boolean) {
    setRowStatus(copied ? 'Link copied.' : '')
    setRowAlert(copied ? '' : 'Couldn\'t copy the link.')
  }

  function askDelete(item: CapturedItem) {
    setRowStatus('')
    setRowAlert('')
    setToDelete(item)
  }

  // BAC-59 R-9: delete one item, then reload the list from the server whatever the answer.
  // BAC-60 R-10: in search view, re-run the latest search (the one in flight, else the one shown)
  // from the first page instead.
  async function confirmDelete() {
    if (!user || !toDelete || deleting) return
    const forAccount = account.current
    const isCurrent = () => account.current === forAccount
    setDeleting(true)
    let gone = false
    try {
      await deleteItem(await user.getIdToken(), toDelete.id)
      gone = true
      if (isCurrent()) setRowStatus('Item deleted.')
    } catch (error) {
      gone = error instanceof ApiError && error.status === 404
      if (isCurrent()) setRowAlert(messageFor(error, { notFound: 'This item was already deleted.' }))
    }
    if (!isCurrent()) return
    setDeleting(false)
    setToDelete(null)
    const deletedId = toDelete.id
    const query = pendingQuery.current ?? shownQuery.current
    if (query === null) {
      // BAC-95 R-6: with older pages loaded, a reload would drop them; remove the item in place.
      if (pagesShown.current > 1) {
        if (gone) setItems((current) => current.filter((item) => item.id !== deletedId))
        return
      }
      reloadItems(user)
      return
    }
    // The list held behind the search is not reloaded; drop the item from it so leaving the
    // search through Privacy doesn't show it again.
    setItems((current) => current.filter((item) => item.id !== deletedId))
    void runSearch(user, query.text, query.mode)
  }

  // R-29: account `uid` was deleted. If it is still signed in, sign it out first (a failed sign-out
  // rejects, so the dialog can say so). If no one is signed in, Firebase already signed out (it does
  // so itself when a deleted user's token refresh fails): just show the notice. If another account
  // is signed in, leave it alone.
  async function accountDeleted(uid: string) {
    if (!auth) return
    const current = auth.currentUser
    if (current && current.uid !== uid) return
    if (current) await signOut(auth)
    setNotice('Your account was deleted.')
  }

  if (!firebaseConfigured || !auth) {
    return <main className="shell"><h1>TopicTrail</h1><p>Sign-in is not configured. Set the Firebase dashboard environment values to continue.</p></main>
  }

  if (!user && !authReady) {
    return <main className="shell" aria-busy="true" />
  }

  if (!user) {
    return (
      <main className="shell">
        <header><p className="eyebrow">YOUR PERSONAL LIBRARY</p><h1>TopicTrail</h1><p>Sign in to view the pages and videos you captured.</p></header>
        {notice && <p role="status">{notice}</p>}
        <button onClick={() => void handleSignIn()}>Continue with Google</button>
        {message && <p role="alert">{message}</p>}
      </main>
    )
  }

  const privacy = view === 'privacy'
  const topics = view === 'topics'
  const listLoading = loading && !search && !searching
  // BAC-93 R-13, R-14: item titles are h3, under a day h2 in the library or the results h2 in search.
  const renderItem = (item: SearchResult, showDate: boolean) => {
    const shared = {
      item,
      preview: previews.get(item.id) ?? previewFor(item),
      titleLevel: 'h3' as const,
      onDelete: askDelete,
      deleteDisabled: deleting,
      onCopied: linkCopied,
    }
    // BAC-93 R-11, R-12: rows in list view, cards in grid view; the same item, actions and headings.
    return libraryView === 'list'
      ? <ItemListRow key={item.id} {...shared} when={showDate ? 'date' : 'time'} />
      : <ItemCard key={item.id} {...shared} showDate={showDate} />
  }
  const listClass = libraryView === 'list' ? 'items list-rows' : 'items card-grid'

  function chooseLibraryView(next: LibraryView) {
    setLibraryView(next)
    saveLibraryView(next)
  }

  return (
    <>
      <AppBar view={view} onNavigate={navigate} email={user.email} onSignOut={() => void signOut(auth)} />
      <main className="shell">
        {/* BAC-93 R-22: the privacy page has its own title and intro, as in the extension. */}
        {!privacy && (
          <div className="title-row">
            <div>
              <h1>{topics ? 'Your topics' : 'Your library'}</h1>
              {view === 'library' && !search && !listLoading && !message && items.length > 0 && <p className="page-sub">{libraryCount(items.length, nextCursor !== null)}</p>}
            </div>
            {view === 'library' && <ViewToggle value={libraryView} onChange={chooseLibraryView} />}
          </div>
        )}
        {privacy
          ? <PrivacyPage key={user.uid} user={user} onItemsChanged={() => reloadItems(user)} onAccountDeleted={accountDeleted} />
          : topics
          ? <TopicsPage key={user.uid} user={user} />
          : (
            <>
              <SearchForm
                draft={draft}
                onDraftChange={setDraft}
                mode={mode}
                onModeChange={setMode}
                onSearch={(text) => void runSearch(user, text, mode)}
                onClear={handleClear}
                searching={searching}
                showClear={search !== null}
              />
              {/* One status region, so a row status and the search status are announced together. */}
              {(listLoading || rowStatus || searching || search) && (
                <p role="status">
                  {listLoading
                    ? 'Loading your items…'
                    : <>
                      {rowStatus && <span>{rowStatus}</span>}
                      {rowStatus && (searching || search) && ' '}
                      {(searching || search) && <span>{searchStatus(searching, slowSearch, search)}</span>}
                    </>}
                </p>
              )}
              {!search && message && <p role="alert">{message}</p>}
              {searchAlert && <p role="alert">{searchAlert}</p>}
              {rowAlert && <p role="alert">{rowAlert}</p>}
              {search && <h2 className="results-heading">Results for “{search.text}”</h2>}
              {!search && !loading && !message && items.length === 0 && <p>No captured items yet.</p>}
              {listLoading && (libraryView === 'list' ? <SkeletonRows /> : <SkeletonCards />)}
              {!search && items.length > 0 && (
                <FilterChips counts={kindCounts} total={items.length} value={kindFilter} onChange={setKindFilter} />
              )}
              {search
                ? <ul className={listClass} aria-busy={searching || undefined}>{search.items.map((item) => renderItem(item, true))}</ul>
                : (
                  <>
                    {items.length > 0 && dayGroups.length === 0 && <p>{emptyKindMessage(items.length, nextCursor !== null)}</p>}
                    {dayGroups.map((group) => (
                      <section key={group.key} className="day-group" aria-labelledby={`day-${group.key}`}>
                        <h2 id={`day-${group.key}`} className="day-label">{group.label}</h2>
                        <ul className={listClass} aria-busy={searching || undefined}>{group.items.map((item) => renderItem(item, false))}</ul>
                      </section>
                    ))}
                    {/* BAC-95 R-2, R-3: below the list, under any filter, until every item is loaded. */}
                    {nextCursor && !listLoading && items.length > 0 && (
                      // aria-disabled, not disabled: a disabled button drops keyboard focus.
                      <button className="secondary load-more" aria-disabled={loadingMore || searching} aria-busy={loadingMore || undefined} onClick={() => { if (!loadingMore && !searching) void loadMore(user, nextCursor) }}>Load more</button>
                    )}
                    {moreAlert && <p role="alert">{moreAlert}</p>}
                  </>
                )}
              {search?.nextCursor && (
                <button className="secondary" disabled={searching} onClick={() => void runSearch(user, search.text, search.mode, search.nextCursor ?? undefined)}>Load more</button>
              )}
            </>
          )}
        {toDelete && (
          <ConfirmDialog
            title="Delete this item?"
            body={<><p>“{toDelete.title}” and its summary are deleted. This can't be undone.</p><p>{BACKUP_NOTE}</p></>}
            confirmLabel="Delete item"
            danger
            busy={deleting}
            onConfirm={() => void confirmDelete()}
            onCancel={() => setToDelete(null)}
          />
        )}
      </main>
    </>
  )
}

/** BAC-93 R-5, BAC-95 R-7: "latest" only while the server says older items exist. */
function libraryCount(count: number, more: boolean): string {
  if (more) return `Your latest ${count} links`
  return count === 1 ? '1 link saved' : `${count} links saved`
}

/** BAC-95 R-8: a filter with no match among the loaded items. */
function emptyKindMessage(count: number, more: boolean): string {
  return more ? `No links of this kind in your latest ${count}. Load more to look further back.` : 'No links of this kind.'
}

/** R-5, R-7: one polite status line for the search, so the end of a search is announced too. */
function searchStatus(searching: boolean, slow: boolean, search: ShownSearch | null): string {
  if (searching) return slow ? 'Searching… the first search can take a few seconds.' : 'Searching…'
  const count = search?.items.length ?? 0
  // BAC-99 R-7: an empty keyword search means no words matched, not that items are still embedding.
  if (count === 0 && search?.mode === 'KEYWORD') return NO_KEYWORD_MATCH
  if (count === 0) return 'No matching items. Recently captured items may not be searchable yet.'
  return count === 1 ? '1 result shown.' : `${count} results shown.`
}

export default App
