// The privacy page (BAC-59 R-2 to R-14, R-26 to R-31): excluded sites, consent, delete data, account.
// No tracking control: pausing and resuming live only in the extension (R-4, removed 2026-11-24).
// Every change is confirmed first and the page renders what the server answered (Decision 1).
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, messageFor, type MessageOverrides } from './api'
import { ConfirmDialog } from './ConfirmDialog'
import { ACCOUNT_DELETE_AVAILABLE, EXPORT_AVAILABLE, ME_AVAILABLE } from './features'
import { auth, signOut, type User } from './firebase'
import {
  DEFAULT_EXCLUDED_SITES,
  MAX_EXCLUDED_SITES,
  dayRangeToInstants,
  deleteAccount,
  deleteItems,
  exportData,
  getConsent,
  getMe,
  getSettings,
  normalizeHost,
  revokeConsent,
  updateSettings,
  type Account,
  type ConsentRecord,
  type DeleteRequest,
  type UserSettings,
} from './privacy'

export type PrivacyUser = Pick<User, 'uid' | 'email' | 'getIdToken'>

interface PrivacyPageProps {
  user: PrivacyUser
  /** Called after a delete so the library list can be reloaded (R-12). */
  onItemsChanged: () => void
  /**
   * Called with the deleted account's uid once the deletion is accepted; the caller signs out if
   * that account is still signed in, and rejects if signing out failed (R-29).
   */
  onAccountDeleted: (uid: string) => Promise<void>
}

export const EXPORT_PREPARING = 'Preparing your export…'
export const EXPORT_SAVED = 'Your export was saved to your downloads. It contains your captured pages and videos unencrypted, so keep it somewhere safe.'
export const ME_SESSION_ENDED = 'Your session has ended. Sign in again. If you deleted your account, signing in starts a new, empty one.'
export const SESSION_ENDED = 'Your session has ended. Sign in again.'
/** R-32: deleting items keeps the account's key, so copies stay in the backups until they expire. */
export const BACKUP_NOTE = 'Copies stay in the database backups for up to 7 days, until those backups expire.'
export const DELETE_UNCONFIRMED = 'We couldn\'t confirm whether your account was deleted. Try again.'
export const DELETING_ACCOUNT = 'Deleting your account…'
export const SIGN_OUT_FAILED = 'Your account was deleted, but signing out failed. Try again.'
// Answers that come before the deletion handler runs, so the account was certainly not deleted.
// Any other status (a proxy 408 or 499, an unexpected 2xx, a 5xx) may follow a deletion (R-29).
const CLEAR_REFUSALS = new Set([403, 404, 405, 429])
// Refresh failures meaning the Firebase account no longer exists or was disabled (R-29).
const ACCOUNT_GONE = new Set(['auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found'])
// The object URL is revoked in a later task than the click, so no browser cancels the download (R-26).
const REVOKE_DELAY_MS = 1000

interface PendingAction {
  title: string
  body: ReactNode
  confirmLabel: string
  requirePhrase?: string
  /** Runs the request and returns the status line to show. */
  run: (idToken: string) => Promise<string>
  overrides?: MessageOverrides
}

interface Loaded {
  settings: UserSettings
  consent: ConsentRecord | null
}

const SITE_OVERRIDES: MessageOverrides = { validation: 'The server didn\'t accept this site.' }

export function PrivacyPage({ user, onItemsChanged, onAccountDeleted }: PrivacyPageProps) {
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loadKey, setLoadKey] = useState(0)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [alert, setAlert] = useState('')
  const [siteInput, setSiteInput] = useState('')
  const [siteError, setSiteError] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [rangeError, setRangeError] = useState('')
  const [me, setMe] = useState<Account | null>(null)
  const [meError, setMeError] = useState('')
  const [exporting, setExporting] = useState(false)
  /** The email to type and the account's uid, both fixed when the delete-account dialog opens (R-28, R-29); null while closed. */
  const [accountDialog, setAccountDialog] = useState<{ phrase: string; uid: string } | null>(null)
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountError, setAccountError] = useState('')
  // Set synchronously, so a double click sends one DELETE (R-29).
  const accountRequest = useRef(false)
  // Set once the deletion is known, so a retry after a failed sign-out only signs out again.
  const accountDeleted = useRef(false)
  // Drops answers that arrive after the page was closed or the account changed (R-1).
  const alive = useRef(true)
  const ids = { site: useId(), siteError: useId(), sitesFull: useId(), from: useId(), to: useId(), rangeError: useId(), exportReason: useId(), accountReason: useId() }

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    let current = true
    void user.getIdToken()
      .then((idToken) => Promise.all([getSettings(idToken), getConsent(idToken)]))
      .then(([settings, consentState]) => { if (current) setData({ settings, consent: consentState.active }) })
      .catch((error: unknown) => { if (current) setLoadError(messageFor(error)) })
    return () => { current = false }
  }, [user, loadKey])

  // R-27: the account's email and creation date; on failure the Firebase email stays, without a date.
  useEffect(() => {
    if (!ME_AVAILABLE) return
    let current = true
    void user.getIdToken()
      .then(getMe)
      .then((account) => { if (current) setMe(account) })
      .catch((error: unknown) => { if (current && error instanceof ApiError && error.status === 401) setMeError(ME_SESSION_ENDED) })
    return () => { current = false }
  }, [user])

  function retry() {
    setLoadError('')
    setLoadKey((key) => key + 1)
  }

  function ask(action: PendingAction) {
    setStatus('')
    setAlert('')
    setPending(action)
  }

  async function confirmPending() {
    if (!pending || busy) return
    setBusy(true)
    try {
      const idToken = await user.getIdToken()
      const message = await pending.run(idToken)
      if (alive.current) setStatus(message)
    } catch (error) {
      if (alive.current) setAlert(messageFor(error, pending.overrides))
    } finally {
      if (alive.current) {
        setBusy(false)
        setPending(null)
      }
    }
  }

  const showSettings = (settings: UserSettings) => {
    if (alive.current) setData((previous) => previous && { ...previous, settings })
  }

  if (loadError) {
    return (
      <section className="privacy">
        <p role="alert">{loadError}</p>
        <button onClick={retry}>Try again</button>
      </section>
    )
  }
  if (!data) return <section className="privacy"><p role="status">Loading your privacy settings…</p></section>

  const { settings, consent } = data
  const sites = settings.excludedSites
  const sitesFull = sites.length >= MAX_EXCLUDED_SITES

  // Excluded sites (R-5 to R-7)
  function submitSite(event: FormEvent) {
    event.preventDefault()
    const result = normalizeHost(siteInput)
    if ('error' in result) {
      setSiteError('Enter a site like example.com.')
      return
    }
    const { host } = result
    if (sites.includes(host)) {
      setSiteError(`${host} is already excluded.`)
      return
    }
    setSiteError('')
    ask({
      title: 'Exclude this site?',
      body: <p>The extension won't capture pages on {host}.</p>,
      confirmLabel: 'Exclude site',
      overrides: SITE_OVERRIDES,
      run: async (idToken) => {
        showSettings(await updateSettings(idToken, { excludedSites: [...sites, host] }))
        if (alive.current) setSiteInput('')
        return `${host} is now excluded.`
      },
    })
  }

  function askRemoveSite(host: string) {
    ask({
      title: 'Remove this site?',
      body: (
        <>
          <p>The extension may capture pages on {host} again.</p>
          {DEFAULT_EXCLUDED_SITES.includes(host) && <p>It was excluded by default because it is sensitive.</p>}
        </>
      ),
      confirmLabel: 'Remove site',
      overrides: SITE_OVERRIDES,
      run: async (idToken) => {
        showSettings(await updateSettings(idToken, { excludedSites: sites.filter((site) => site !== host) }))
        return `${host} is no longer excluded.`
      },
    })
  }

  // Consent (R-8)
  function askWithdraw() {
    ask({
      title: 'Withdraw consent?',
      body: (
        <ul>
          <li>Tracking is paused.</li>
          <li>Items the extension captured but hasn't uploaded yet are discarded.</li>
          <li>Items already stored stay until you delete them.</li>
          <li>You can give consent again in the TopicTrail extension.</li>
        </ul>
      ),
      confirmLabel: 'Withdraw consent',
      run: async (idToken) => {
        const settings = await revokeConsent(idToken)
        // The withdrawal is committed: show it even if the consent reload below fails,
        // so the page never shows an active consent the server no longer has.
        if (alive.current) setData((previous) => previous && { settings, consent: null })
        try {
          const consentState = await getConsent(idToken)
          if (alive.current) setData((previous) => previous && { ...previous, consent: consentState.active })
        } catch (error) {
          if (alive.current) setAlert(messageFor(error))
        }
        return 'Consent withdrawn. Tracking is paused.'
      },
    })
  }

  // Delete data (R-10 to R-12)
  async function runDelete(idToken: string, request: DeleteRequest, emptyMessage: string) {
    const { deletedCount } = await deleteItems(idToken, request)
    const reload = getSettings(idToken)
    if (alive.current) onItemsChanged()
    try {
      showSettings(await reload)
    } catch (error) {
      if (alive.current) setAlert(messageFor(error))
    }
    if (deletedCount === 0) return emptyMessage
    return `Deleted ${deletedCount} ${deletedCount === 1 ? 'item' : 'items'}.`
  }

  function submitRange(event: FormEvent) {
    event.preventDefault()
    const range = dayRangeToInstants(fromDay, toDay)
    if ('error' in range) {
      setRangeError(range.error === 'missing' ? 'Choose both days.' : 'The first day must not be after the last day.')
      return
    }
    setRangeError('')
    const words = fromDay === toDay ? `on ${formatDay(fromDay)}` : `from ${formatDay(fromDay)} to ${formatDay(toDay)}`
    ask({
      title: 'Delete items in this range?',
      body: (
        <>
          <p>Items first captured {words} are deleted, with their topics and summaries. This can't be undone.</p>
          <p>Only items first captured on those days are deleted. Older items you watched or read again in that range stay.</p>
          <p>{BACKUP_NOTE}</p>
        </>
      ),
      confirmLabel: 'Delete items',
      overrides: { validation: 'The server didn\'t accept this range.' },
      run: (idToken) => runDelete(idToken, range, 'No items were first captured in that range.'),
    })
  }

  function askDeleteAll() {
    ask({
      title: 'Delete all data?',
      body: (
        <>
          <p>Every captured item, topic and summary is deleted. This can't be undone.</p>
          <p>Your account, settings and consent history stay.</p>
          <p>{BACKUP_NOTE}</p>
        </>
      ),
      confirmLabel: 'Delete all data',
      requirePhrase: 'DELETE',
      run: (idToken) => runDelete(idToken, { all: true }, 'Deleted 0 items.'),
    })
  }

  // Export (R-26): the file goes straight to the downloads; nothing of it is kept or shown.
  async function startExport() {
    if (!EXPORT_AVAILABLE || exporting) return
    setAlert('')
    setStatus(EXPORT_PREPARING)
    setExporting(true)
    try {
      const { blob, filename } = await exportData(await user.getIdToken())
      if (!alive.current) return
      saveFile(blob, filename)
      setStatus(EXPORT_SAVED)
    } catch (error) {
      if (alive.current) {
        setStatus('')
        setAlert(messageFor(error))
      }
    } finally {
      if (alive.current) setExporting(false)
    }
  }

  // Account deletion (R-28 to R-30)
  function askDeleteAccount() {
    setStatus('')
    setAlert('')
    setAccountError('')
    setAccountDialog({ phrase: me?.email ?? user.email ?? '', uid: user.uid })
  }

  function closeAccountDialog() {
    setAccountDialog(null)
    setAccountError('')
  }

  async function confirmDeleteAccount(uid: string) {
    if (!ACCOUNT_DELETE_AVAILABLE || accountRequest.current) return
    accountRequest.current = true
    setAccountBusy(true)
    setAccountError('')
    const fail = (message: string) => {
      accountRequest.current = false
      if (!alive.current) return
      setAccountBusy(false)
      setAccountError(message)
    }

    // A retry after a failed sign-out only signs out again: the deletion is already known.
    if (!accountDeleted.current) {
      let idToken: string | null
      try {
        idToken = await user.getIdToken(true)
      } catch (error) {
        // BAC-42 deletes the Firebase user first, so after a lost `202`, or a deletion made
        // elsewhere, the refresh fails (Firebase reports it as `user-token-expired` and has
        // already signed out). Any other failure sends nothing (R-29).
        if (!ACCOUNT_GONE.has(firebaseCode(error))) {
          fail(SESSION_ENDED)
          return
        }
        idToken = null
      }
      if (idToken !== null) {
        try {
          await deleteAccount(idToken)
        } catch (error) {
          // A `401` other than `ACCOUNT_DELETED` refused the token before the deletion ran (R-29).
          fail(isRefusedToken(error) ? SESSION_ENDED : isClearRefusal(error) ? messageFor(error) : DELETE_UNCONFIRMED)
          return
        }
      }
      accountDeleted.current = true
    }
    // Reported even if the page closed meanwhile, for the account that opened the dialog.
    try {
      await onAccountDeleted(uid)
    } catch {
      fail(SIGN_OUT_FAILED)
    }
  }

  return (
    <section className="privacy">
      {status && <p role="status">{status}</p>}
      {alert && <p role="alert">{alert}</p>}

      <section className="panel" aria-labelledby={`${ids.site}-sites`}>
        <h2 id={`${ids.site}-sites`}>Excluded sites</h2>
        <p>The extension never captures pages on these sites.</p>
        <form className="row" onSubmit={submitSite} noValidate>
          <label htmlFor={ids.site}>Add site</label>
          <input
            id={ids.site}
            value={siteInput}
            placeholder="example.com"
            autoComplete="off"
            disabled={sitesFull}
            aria-invalid={Boolean(siteError)}
            aria-describedby={[siteError && ids.siteError, sitesFull && ids.sitesFull].filter(Boolean).join(' ') || undefined}
            onChange={(event) => { setSiteInput(event.target.value); setSiteError('') }}
          />
          <button type="submit" disabled={busy || sitesFull}>Add site</button>
        </form>
        {siteError && <p id={ids.siteError} className="field-error">{siteError}</p>}
        {sitesFull && <p id={ids.sitesFull} className="hint">You can exclude at most {MAX_EXCLUDED_SITES} sites. Remove one to add another.</p>}
        {sites.length === 0
          ? <p>No sites are excluded.</p>
          : (
            <ul className="sites">
              {sites.map((host) => (
                <li key={host}>
                  <span>{host}</span>
                  <button className="secondary" aria-label={`Remove ${host}`} disabled={busy} onClick={() => askRemoveSite(host)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
      </section>

      <section className="panel" aria-labelledby={`${ids.site}-consent`}>
        <h2 id={`${ids.site}-consent`}>Consent</h2>
        {consent
          ? (
            <>
              <p>You consented on {formatDate(consent.givenAt)} to capturing: {consent.allowedTypes.map((type) => type.toLowerCase()).join(', ')}.</p>
              <button disabled={busy} onClick={askWithdraw}>Withdraw consent</button>
            </>
          )
          : <p>No active consent. Consent is given in the TopicTrail extension.</p>}
      </section>

      <section className="panel" aria-labelledby={`${ids.site}-delete`}>
        <h2 id={`${ids.site}-delete`}>Delete data</h2>
        <h3>Delete a date range</h3>
        <form className="row" onSubmit={submitRange} noValidate>
          <label htmlFor={ids.from}>First captured from</label>
          <input id={ids.from} type="date" value={fromDay} onChange={(event) => { setFromDay(event.target.value); setRangeError('') }} />
          <label htmlFor={ids.to}>to (inclusive)</label>
          <input id={ids.to} type="date" value={toDay} onChange={(event) => { setToDay(event.target.value); setRangeError('') }} />
          <button type="submit" disabled={busy}>Delete range</button>
        </form>
        {rangeError && <p id={ids.rangeError} className="field-error">{rangeError}</p>}
        <h3>Delete everything</h3>
        <p>Deletes every item, topic and summary. Your account and settings stay.</p>
        <button disabled={busy} onClick={askDeleteAll}>Delete all data</button>
      </section>

      <section className="panel" aria-labelledby={`${ids.site}-account`}>
        <h2 id={`${ids.site}-account`}>Account</h2>
        <p>Signed in as {me?.email ?? user.email ?? 'your account'}</p>
        {me && <p>Member since {formatDate(me.createdAt)}</p>}
        {meError && <p role="alert">{meError}</p>}
        <div className="row">
          <button className="secondary" onClick={() => { if (auth) void signOut(auth) }}>Sign out</button>
        </div>
        <div className="row">
          {EXPORT_AVAILABLE
            ? <button className="secondary" disabled={exporting} onClick={() => void startExport()}>Export my data</button>
            : (
              <>
                <button className="secondary" disabled aria-describedby={ids.exportReason}>Export my data</button>
                <span id={ids.exportReason} className="hint">Export is not available yet.</span>
              </>
            )}
        </div>
        <div className="row">
          {ACCOUNT_DELETE_AVAILABLE
            ? (
              <button className="secondary" aria-haspopup="dialog" disabled={busy || accountBusy || exporting || pending !== null} onClick={askDeleteAccount}>
                Delete my account
              </button>
            )
            : (
              <>
                <button className="secondary" disabled aria-describedby={ids.accountReason}>Delete my account</button>
                <span id={ids.accountReason} className="hint">Account deletion is not available yet.</span>
              </>
            )}
        </div>
      </section>

      {accountDialog && (
        <ConfirmDialog
          title="Delete your account?"
          body={(
            <ul>
              <li>Your account and every item, topic, summary, setting and consent record are deleted from TopicTrail. They can't be recovered.</li>
              <li>Encrypted backups become unreadable when the scheduled destruction of your account's key completes.</li>
              <li>Signing in again on any device starts a new, empty account.</li>
              <li>Export your data first if you want to keep a copy.</li>
              <li>Captured items the TopicTrail extension hasn't uploaded yet, and its stored settings, stay on that computer. Remove the extension from Chrome to delete them.</li>
            </ul>
          )}
          confirmLabel="Delete my account"
          requirePhrase={accountDialog.phrase}
          phraseIgnoresCase
          error={accountError}
          busy={accountBusy}
          busyText={DELETING_ACCOUNT}
          onConfirm={() => void confirmDeleteAccount(accountDialog.uid)}
          onCancel={closeAccountDialog}
        />
      )}

      {pending && (
        <ConfirmDialog
          title={pending.title}
          body={pending.body}
          confirmLabel={pending.confirmLabel}
          requirePhrase={pending.requirePhrase}
          busy={busy}
          onConfirm={() => void confirmPending()}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  )
}

const isClearRefusal = (error: unknown) => error instanceof ApiError && CLEAR_REFUSALS.has(error.status)
const isRefusedToken = (error: unknown) => error instanceof ApiError && error.status === 401

const firebaseCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : ''

/** Saves through a temporary object URL and an `<a download>` in the document (R-26). */
function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
}

function formatDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatDate(instant: string): string {
  const date = new Date(instant)
  return Number.isNaN(date.getTime()) ? 'an unknown date' : date.toLocaleDateString()
}
