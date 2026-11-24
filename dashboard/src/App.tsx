import { useCallback, useEffect, useRef, useState } from 'react'
import { messageFor } from './api'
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
import { loadItems, type CapturedItem } from './items'
import { PrivacyPage } from './PrivacyPage'
import { deleteItem } from './privacy'

type View = 'library' | 'privacy'

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [view, setView] = useState<View>('library')
  const [items, setItems] = useState<CapturedItem[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [toDelete, setToDelete] = useState<CapturedItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [rowStatus, setRowStatus] = useState('')
  const [rowAlert, setRowAlert] = useState('')
  // Kept apart from `message`, which every auth change clears; cleared at the next sign-in (R-29).
  const [notice, setNotice] = useState('')
  // Raised on every account change and every list request; an answer for an older value is dropped (R-1).
  const generation = useRef(0)
  const account = useRef(0)

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, (nextUser) => {
      generation.current += 1
      account.current += 1
      setUser(nextUser)
      setView('library')
      setItems([])
      setMessage('')
      setToDelete(null)
      setDeleting(false)
      setRowStatus('')
      setRowAlert('')
      setLoading(Boolean(nextUser))
      if (nextUser) setNotice('')
    })
  }, [])

  const reloadItems = useCallback((forUser: User) => {
    const request = ++generation.current
    const isCurrent = () => generation.current === request
    void forUser.getIdToken()
      .then(loadItems)
      .then((result) => { if (isCurrent()) { setItems(result); setMessage('') } })
      .catch((error: unknown) => { if (isCurrent()) setMessage(error instanceof Error ? error.message : 'Could not load captured items.') })
      .finally(() => { if (isCurrent()) setLoading(false) })
  }, [])

  useEffect(() => {
    if (user) reloadItems(user)
  }, [user, reloadItems])

  async function handleSignIn() {
    if (!auth) return
    setMessage('')
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch {
      setMessage('Sign-in failed. Check your details and try again.')
    }
  }

  function askDelete(item: CapturedItem) {
    setRowStatus('')
    setRowAlert('')
    setToDelete(item)
  }

  // R-9: delete one item, then reload the list from the server whatever the answer.
  async function confirmDelete() {
    if (!user || !toDelete || deleting) return
    const forAccount = account.current
    const isCurrent = () => account.current === forAccount
    setDeleting(true)
    try {
      await deleteItem(await user.getIdToken(), toDelete.id)
      if (isCurrent()) setRowStatus('Item deleted.')
    } catch (error) {
      if (isCurrent()) setRowAlert(messageFor(error, { notFound: 'This item was already deleted.' }))
    }
    if (!isCurrent()) return
    setDeleting(false)
    setToDelete(null)
    reloadItems(user)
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

  return (
    <main className="shell">
      <header className="library-header">
        <div>
          <p className="eyebrow">YOUR PERSONAL LIBRARY</p>
          <h1>{privacy ? 'Privacy settings' : 'Captured items'}</h1>
          <p>Signed in as {user.email ?? 'your account'}</p>
        </div>
        <nav className="header-actions">
          <button className="secondary" onClick={() => setView(privacy ? 'library' : 'privacy')}>{privacy ? 'Library' : 'Privacy'}</button>
          <button className="secondary" onClick={() => void signOut(auth)}>Sign out</button>
        </nav>
      </header>
      {privacy
        ? <PrivacyPage key={user.uid} user={user} onItemsChanged={() => reloadItems(user)} onAccountDeleted={accountDeleted} />
        : (
          <>
            {loading && <p role="status">Loading your items…</p>}
            {!loading && rowStatus && <p role="status">{rowStatus}</p>}
            {message && <p role="alert">{message}</p>}
            {rowAlert && <p role="alert">{rowAlert}</p>}
            {!loading && !message && items.length === 0 && <p>No captured items yet.</p>}
            <ul className="items">
              {items.map((item) => (
                <li key={item.id}>
                  <h2>{item.title}</h2>
                  <p>{item.platform} · {new Date(item.capturedAt).toLocaleDateString()}</p>
                  <div className="row">
                    {isWebUrl(item.sourceUrl) && <a href={item.sourceUrl} target="_blank" rel="noreferrer">Open source</a>}
                    <button className="secondary" aria-label={`Delete ${item.title}`} disabled={deleting} onClick={() => askDelete(item)}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      {toDelete && (
        <ConfirmDialog
          title="Delete this item?"
          body={<p>“{toDelete.title}” and its summary are deleted. This can't be undone.</p>}
          confirmLabel="Delete item"
          busy={deleting}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setToDelete(null)}
        />
      )}
    </main>
  )
}

function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export default App
