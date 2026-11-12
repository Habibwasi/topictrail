import { useEffect, useState } from 'react'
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

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [items, setItems] = useState<CapturedItem[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      setItems([])
      setMessage('')
      setLoading(Boolean(nextUser))
    })
  }, [])

  useEffect(() => {
    let current = true
    if (user) {
      void user.getIdToken()
        .then(loadItems)
        .then((result) => { if (current) setItems(result) })
        .catch((error: unknown) => { if (current) setMessage(error instanceof Error ? error.message : 'Could not load captured items.') })
        .finally(() => { if (current) setLoading(false) })
    }
    return () => { current = false }
  }, [user])

  async function handleSignIn() {
    if (!auth) return
    setMessage('')
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch {
      setMessage('Sign-in failed. Check your details and try again.')
    }
  }

  if (!firebaseConfigured || !auth) {
    return <main className="shell"><h1>TopicTrail</h1><p>Sign-in is not configured. Set the Firebase dashboard environment values to continue.</p></main>
  }

  if (!user) {
    return (
      <main className="shell">
        <header><p className="eyebrow">YOUR PERSONAL LIBRARY</p><h1>TopicTrail</h1><p>Sign in to view the pages and videos you captured.</p></header>
        <button onClick={() => void handleSignIn()}>Continue with Google</button>
        {message && <p role="alert">{message}</p>}
      </main>
    )
  }

  return (
    <main className="shell">
      <header className="library-header">
        <div><p className="eyebrow">YOUR PERSONAL LIBRARY</p><h1>Captured items</h1><p>Signed in as {user.email ?? 'your account'}</p></div>
        <button className="secondary" onClick={() => void signOut(auth)}>Sign out</button>
      </header>
      {loading && <p role="status">Loading your items…</p>}
      {message && <p role="alert">{message}</p>}
      {!loading && !message && items.length === 0 && <p>No captured items yet.</p>}
      <ul className="items">
        {items.map((item) => (
          <li key={item.id}>
            <h2>{item.title}</h2>
            <p>{item.platform} · {new Date(item.capturedAt).toLocaleDateString()}</p>
            {isWebUrl(item.sourceUrl) && <a href={item.sourceUrl} target="_blank" rel="noreferrer">Open source</a>}
          </li>
        ))}
      </ul>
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
