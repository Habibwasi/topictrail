import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import WithdrawWarning from '../../components/WithdrawWarning';
import { DASHBOARD_EXPORT_AVAILABLE, dashboardUrl } from '../../lib/config';
import { isActive } from '../../lib/consentManager';
import {
  DEFAULT_REMINDER,
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_STATE,
  ExtensionStorage,
  NotSignedInError,
} from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import {
  coveredBy,
  DEFAULT_EXCLUDED_SITES,
  MAX_EXCLUDED_SITES,
  normalizeHost,
  RULE_BOUNDS,
} from '../../lib/privacySettings';
import { MarkIcon } from '../../lib/ui/icons';
import type { Account, ReminderInterval, ReminderState, StoredConsent, SyncState, UserSettings } from '../../lib/types';

interface PageState {
  loading: boolean;
  account: Account | null;
  settings: UserSettings;
  consent: StoredConsent | null;
  syncState: SyncState;
  reminder: ReminderState;
  /** Queued and "couldn't upload" items: what a withdrawal deletes (BAC-26 R-26). */
  unsent: number;
}

const INITIAL: PageState = {
  loading: true,
  account: null,
  settings: DEFAULT_SETTINGS,
  consent: null,
  syncState: DEFAULT_SYNC_STATE,
  reminder: DEFAULT_REMINDER,
  unsent: 0,
};

/** Reads the signed-in account and its data, and re-reads when any of it changes (R-1). */
function usePageState(): { state: PageState; reload: () => Promise<void> } {
  const [state, setState] = useState<PageState>(INITIAL);
  const alive = useRef(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const run = ++latest.current;
    const account = await ExtensionStorage.getActiveAccount();
    let next: PageState = { ...INITIAL, loading: false, account };
    if (account) {
      // Every value is read for the account just found, so a switch in between can't mix two accounts.
      const store = ExtensionStorage.forAccount(account.uid);
      const [settings, consent, syncState, reminder, pending, failed] = await Promise.all([
        store.getSettings(),
        store.getConsent(),
        store.getSyncState(),
        store.getReminder(),
        store.loadPending(),
        store.loadFailed(),
      ]);
      next = { ...next, settings, consent, syncState, reminder, unsent: pending.length + failed.length };
    }
    // Only the newest read is shown; an older one finishing late is dropped.
    if (alive.current && run === latest.current) setState(next);
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    const stop = ExtensionStorage.watchActive(() => void reload());
    return () => {
      alive.current = false;
      stop();
    };
  }, [reload]);

  return { state, reload };
}

const TYPE_WORDS = {
  VIDEO: 'Videos',
  ARTICLE: 'Articles and web pages',
} as const;
const REMINDER_CHOICES: ReadonlyArray<{
  days: ReminderInterval;
  label: string;
}> = [
  { days: 1, label: 'Every day' },
  { days: 7, label: 'Every week' },
  { days: 30, label: 'Every 30 days' },
];
/** The page's sections, for the section nav (BAC-94 R-16). */
const SECTIONS = [
  { id: 'tracking', label: 'Tracking' },
  { id: 'capture', label: 'What may be captured' },
  { id: 'sites', label: 'Excluded sites' },
  { id: 'video-rule', label: 'When a video counts' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'data', label: 'Your data' },
] as const;
const DASHBOARD_NOTE = 'Items already in your account stay there. Delete them in the dashboard.';
const SWITCHED = 'You switched accounts. Nothing was changed.';
const THRESHOLD_ERROR = 'Choose 10 to 100 %, in steps of 5.';
const SECONDS_ERROR = 'Choose 5 to 120 seconds.';

async function requestSync() {
  try {
    await sendToBackground({ type: 'sync-now' });
  } catch {
    // The background retries on its alarm (BAC-32 R-19).
  }
}

const percentOf = (threshold: number) => Math.round(threshold * 100);
const outsideRange = (settings: UserSettings) =>
  settings.engagementThreshold < RULE_BOUNDS.threshold.min ||
  settings.engagementThreshold > RULE_BOUNDS.threshold.max ||
  settings.continuationTimeSec < RULE_BOUNDS.continuationTimeSec.min ||
  settings.continuationTimeSec > RULE_BOUNDS.continuationTimeSec.max;

function PrivacyPage() {
  const { state, reload } = usePageState();
  // Kept here because the page below is rebuilt for the new account.
  const [switched, setSwitched] = useState(false);
  if (state.loading) return null; // no wrong state flashes (R-1)
  if (!state.account) {
    return (
      <div className="privacy-page">
        <AppBar email={null} />
        <div className="page-wrap">
          <main className="page-main">
            <div className="page-intro">
              <h1>Privacy settings</h1>
              <p>Sign in from the TopicTrail button in the toolbar.</p>
            </div>
          </main>
        </div>
      </div>
    );
  }
  // Keyed by account: a confirmation, warning or half-typed value never carries over to another one.
  return (
    <SignedInPage
      key={state.account.uid}
      state={state}
      account={state.account}
      switched={switched}
      onSwitched={() => {
        setSwitched(true);
        void reload();
      }}
      onActed={() => setSwitched(false)}
    />
  );
}

interface SignedInProps {
  state: PageState;
  account: Account;
  /** The last write was refused because another account is signed in now (R-3). */
  switched: boolean;
  onSwitched: () => void;
  onActed: () => void;
}

function SignedInPage({ state, account, switched, onSwitched, onActed }: SignedInProps) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  // The consent the warning was opened for: it never shows again for a later consent.
  const [withdrawingFor, setWithdrawingFor] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [siteInput, setSiteInput] = useState('');
  const [siteError, setSiteError] = useState('');
  // null = show what is stored
  const [percentDraft, setPercentDraft] = useState<string | null>(null);
  const [secondsDraft, setSecondsDraft] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState('');
  const removeCancel = useRef<HTMLButtonElement>(null);
  const withdrawButton = useRef<HTMLButtonElement>(null);
  const addInput = useRef<HTMLInputElement>(null);

  const { settings, syncState } = state;
  const uid = account.uid;
  const percent = percentDraft ?? String(percentOf(settings.engagementThreshold));
  const seconds = secondsDraft ?? String(settings.continuationTimeSec);

  useEffect(() => {
    if (removing) removeCancel.current?.focus();
  }, [removing]);

  const consent = isActive(state.consent) ? state.consent : null;
  const withdrawing = consent !== null && withdrawingFor === consent.record.givenAt;

  const closeWithdraw = () => {
    setWithdrawingFor(null);
    setTimeout(() => withdrawButton.current?.focus(), 0); // focus back on the button that opened it
  };
  const closeRemove = () => {
    setRemoving(null);
    setTimeout(() => addInput.current?.focus(), 0);
  };

  /**
   * Runs a write for the account the page showed when the user acted (R-3). A switch in between
   * makes `write()` refuse; the page says so and shows the new account.
   */
  async function act(change: () => Promise<string | void>) {
    setError('');
    setStatus('');
    onActed();
    try {
      const message = await change();
      if (message) setStatus(message);
    } catch (e) {
      if (e instanceof NotSignedInError) onSwitched();
      else setError("Couldn't save the change. Try again.");
      return;
    }
    await requestSync();
  }

  const store = () => ExtensionStorage.forAccount(uid);

  // ---- Tracking (R-4, R-5) ----
  const setTracking = (on: boolean) =>
    act(async () => {
      await store().updateSettings({ trackingPaused: !on });
    });

  // ---- Consent (R-6) ----
  const withdraw = () =>
    act(async () => {
      await store().withdrawConsent();
      setWithdrawingFor(null);
      return 'Consent withdrawn. Tracking is paused.';
    });

  // ---- Excluded sites (R-8, R-9, R-11, R-14) ----
  const atLimit = settings.excludedSites.length >= MAX_EXCLUDED_SITES;
  const unsavedAdds = new Set(
    [...syncState.siteChanges, ...syncState.rejectedSiteChanges].filter((c) => c.op === 'add').map((c) => c.host),
  );

  const addSite = (e: FormEvent) => {
    e.preventDefault();
    setSiteError('');
    const normalized = normalizeHost(siteInput);
    if ('error' in normalized) return setSiteError('Enter a site like example.com.');
    const { host } = normalized;
    const covering = coveredBy(host, settings.excludedSites);
    if (covering) return setSiteError(`${host} is already excluded (${covering}).`);
    void act(async () => {
      const deleted = await store().excludeSite(host);
      setSiteInput('');
      const removed =
        deleted === 0
          ? ''
          : ` ${deleted} ${deleted === 1 ? 'item' : 'items'} from ${host} waiting on this device ${deleted === 1 ? 'was' : 'were'} deleted.`;
      return `${host} is now excluded on this device.${removed} ${DASHBOARD_NOTE}`;
    });
  };

  const removeSite = (host: string) => {
    closeRemove();
    void act(async () => {
      await store().includeSite(host);
      return `${host} is no longer excluded on this device.`;
    });
  };

  // ---- Video rule (R-15) ----
  const saveRule = (e: FormEvent) => {
    e.preventDefault();
    setRuleError('');
    const pct = /^\d+$/.test(percent.trim()) ? Number(percent) : NaN;
    const secs = /^\d+$/.test(seconds.trim()) ? Number(seconds) : NaN;
    const { threshold, continuationTimeSec } = RULE_BOUNDS;
    const pctOk = pct >= threshold.min * 100 && pct <= threshold.max * 100 && pct % (threshold.step * 100) === 0;
    const secsOk = secs >= continuationTimeSec.min && secs <= continuationTimeSec.max;
    if (!pctOk) return setRuleError(THRESHOLD_ERROR);
    if (!secsOk) return setRuleError(SECONDS_ERROR);
    void act(async () => {
      await store().saveRule({
        engagementThreshold: pct / 100,
        continuationTimeSec: secs,
      });
      setPercentDraft(null);
      setSecondsDraft(null);
      return 'Video rule saved on this device.';
    });
  };
  const resetRule = () => {
    setRuleError('');
    void act(async () => {
      await store().saveRule({
        engagementThreshold: RULE_BOUNDS.threshold.min,
        continuationTimeSec: RULE_BOUNDS.continuationTimeSec.min,
      });
      setPercentDraft(null);
      setSecondsDraft(null);
      return 'Video rule set back to the defaults on this device.';
    });
  };

  // ---- Reminders (R-24) ----
  const chooseInterval = (days: ReminderInterval) =>
    act(async () => {
      await store().setReminderInterval(days);
      return `Reminders: ${REMINDER_CHOICES.find((c) => c.days === days)?.label.toLowerCase()}.`;
    });

  const dashboard = dashboardUrl();
  const rejectedSites = syncState.rejectedSiteChanges;

  return (
    <div className="privacy-page">
      <AppBar email={account.email} />
      <div className="page-wrap">
        <SectionNav />
        <main className="page-main">
          <div className="page-intro">
            <h1>Privacy settings</h1>
            {/* "Signed in as" moved to the app bar, so the email shows once (BAC-94 R-17). */}
            <p>
              Changes are saved on this device at once. Tracking, excluded sites and the video rule are also sent to your
              account when you are online; the reminder choice stays on this device.
            </p>
            <p className="page-message" role="status">
              {status}
            </p>
            <p className="page-message page-message-error" role="alert">
              {error || (switched ? SWITCHED : '')}
            </p>
          </div>

          <section id={SECTIONS[0].id} className="card privacy-card card-row" aria-labelledby="h-tracking">
            <div className="card-text">
              <h2 id="h-tracking">Tracking</h2>
              {consent ? (
                <p>
                  {settings.trackingPaused
                    ? 'Paused. Nothing new is captured. Items already waiting stay on this device until you resume.'
                    : 'Tracking is on.'}
                  {syncState.settingsDirty && ' Not saved to your account yet.'}
                </p>
              ) : (
                <p>Nothing is captured. Give consent in the TopicTrail popup to start.</p>
              )}
            </div>
            {consent && (
              <label className="switch switch-labelled">
                <span>Track what I watch and read</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={!settings.trackingPaused}
                  onChange={(e) => void setTracking(e.target.checked)}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            )}
          </section>

          <section id={SECTIONS[1].id} className="card privacy-card" aria-labelledby="h-consent">
            <h2 id="h-consent">What TopicTrail may capture</h2>
            {consent ? (
              <>
                <ul className="chips">
                  {consent.record.allowedTypes.map((type) => (
                    <li key={type}>{TYPE_WORDS[type]}</li>
                  ))}
                </ul>
                {/* One element per sentence: the tests match each one exactly (BAC-94 R-18). */}
                <p>
                  <span>Consent given on {new Date(consent.record.givenAt).toLocaleDateString()}.</span>{' '}
                  <span>Only while tracking is on, and never on excluded sites or pages listed below.</span>{' '}
                  <span>To change what is covered, withdraw consent and give it again in the TopicTrail popup.</span>
                </p>
                {!withdrawing ? (
                  <div>
                    <button
                      type="button"
                      className="btn btn-outline-danger"
                      ref={withdrawButton}
                      onClick={() => setWithdrawingFor(consent.record.givenAt)}
                    >
                      Withdraw consent
                    </button>
                  </div>
                ) : (
                  <WithdrawWarning
                    count={state.unsent}
                    headingLevel="h2"
                    onCancel={closeWithdraw}
                    onConfirm={() => void withdraw()}
                  />
                )}
              </>
            ) : (
              <p>No consent is active, so nothing is captured. Give consent in the TopicTrail popup.</p>
            )}
          </section>

          <section id={SECTIONS[2].id} className="card privacy-card" aria-labelledby="h-sites">
            <div className="card-text">
              <h2 id="h-sites">Excluded sites</h2>
              <p>Pages on these sites, and on their subdomains, are never captured.</p>
            </div>
            {settings.excludedSites.length > 0 && (
              <ul className="site-list">
                {settings.excludedSites.map((host) => (
                  <li key={host}>
                    <span className="site-list-main">
                      <span className="site-list-host">{host}</span>
                      {DEFAULT_EXCLUDED_SITES.includes(host) && <span className="pill">Excluded by default.</span>}
                      {unsavedAdds.has(host) && (
                        <span className="pill pill-warn">On this device only, not saved to your account yet.</span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn-text-danger"
                      aria-label={`Remove ${host}`}
                      onClick={() => setRemoving(host)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {rejectedSites.map(({ op, host }) => (
              <p key={`${op}-${host}`} className="inline-box" role="alert">
                {op === 'add'
                  ? `Couldn't save ${host} to your account. It stays excluded on this device.`
                  : `Couldn't save the removal of ${host} to your account. It stays removed on this device.`}
              </p>
            ))}
            {removing && (
              <div
                className="inline-box inline-dialog"
                role="alertdialog"
                aria-labelledby="remove-title"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') closeRemove();
                }}
              >
                <h3 id="remove-title">Remove {removing}?</h3>
                <p>Pages on {removing} may be captured again.</p>
                {DEFAULT_EXCLUDED_SITES.includes(removing) && <p>It was excluded by default because it is sensitive.</p>}
                <div className="button-row">
                  <button type="button" className="btn btn-primary" ref={removeCancel} onClick={closeRemove}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn-secondary btn-danger-text" onClick={() => removeSite(removing)}>
                    Remove site
                  </button>
                </div>
              </div>
            )}
            <form className="add-site" onSubmit={addSite} noValidate>
              <div className="add-site-row">
                <label className="field">
                  Add a site
                  <input
                    ref={addInput}
                    type="text"
                    placeholder="example.com"
                    value={siteInput}
                    disabled={atLimit}
                    aria-describedby="site-error"
                    aria-invalid={siteError !== ''}
                    onChange={(e) => setSiteInput(e.target.value)}
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={atLimit}>
                  Add site
                </button>
              </div>
              <p id="site-error" className="page-message page-message-error" role="alert">
                {siteError}
              </p>
              {atLimit && (
                <p className="card-note">
                  You have {MAX_EXCLUDED_SITES} excluded sites, the most TopicTrail allows. Remove one to add another.
                </p>
              )}
            </form>
            <p className="card-note">
              On every site, pages under /admin, /wp-admin, /login, /signin, /account, /checkout and /settings are never
              captured.
            </p>
          </section>

          <section id={SECTIONS[3].id} className="card privacy-card" aria-labelledby="h-rule">
            <div className="card-text">
              <h2 id="h-rule">When a video counts</h2>
              <p>
                These apply to YouTube videos. A video counts when you watched at least this share and at least this long
                (or all of it, if it is shorter). Web pages use a fixed rule: 30 seconds of active reading and a quarter
                of the page scrolled.
              </p>
            </div>
            <form className="rule-form" onSubmit={saveRule} noValidate>
              <div className="field-grid">
                <label className="field">
                  Share of the video watched (%)
                  <input type="text" inputMode="numeric" value={percent} onChange={(e) => setPercentDraft(e.target.value)} />
                </label>
                <label className="field">
                  Minimum watching time (seconds)
                  <input type="text" inputMode="numeric" value={seconds} onChange={(e) => setSecondsDraft(e.target.value)} />
                </label>
              </div>
              {outsideRange(settings) && (
                <p className="card-note">Set elsewhere: a stored value is outside this range. Saving needs a value inside it.</p>
              )}
              <p className="page-message page-message-error" role="alert">
                {ruleError}
              </p>
              {syncState.ruleRejected && (
                <p className="page-message page-message-error" role="alert">
                  Couldn't save the video rule to your account.
                </p>
              )}
              {syncState.ruleDirty && !syncState.ruleRejected && <p className="card-note">Not saved to your account yet.</p>}
              <div className="button-row">
                <button type="submit" className="btn btn-primary">
                  Save
                </button>
                <button type="button" className="btn btn-secondary" onClick={resetRule}>
                  Back to defaults
                </button>
              </div>
            </form>
          </section>

          <section id={SECTIONS[4].id} className="card privacy-card card-row" aria-labelledby="h-reminders">
            <div className="card-text">
              <h2 id="h-reminders">Reminders</h2>
              <p>While tracking is on, TopicTrail shows a notice that links to this page.</p>
            </div>
            <label className="inline-field">
              Remind me
              <select
                value={state.reminder.intervalDays}
                onChange={(e) => void chooseInterval(Number(e.target.value) as ReminderInterval)}
              >
                {REMINDER_CHOICES.map(({ days, label }) => (
                  <option key={days} value={days}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <p className="card-note card-full">
              If you don't see reminders, allow notifications for Google Chrome in your system settings.
            </p>
          </section>

          <section id={SECTIONS[5].id} className="card privacy-card card-row" aria-labelledby="h-data">
            <div className="card-text">
              <h2 id="h-data">Your data in your account</h2>
              <p>
                Items already uploaded are stored in your TopicTrail account. Delete one item, a date range or all of them
                in the TopicTrail dashboard: open it and choose Privacy.
                {DASHBOARD_EXPORT_AVAILABLE && ' You can export your data there too.'}
              </p>
            </div>
            {dashboard && (
              <a className="btn btn-secondary" href={dashboard} target="_blank" rel="noopener noreferrer">
                Open the TopicTrail dashboard
              </a>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

/** The page's app bar: the mark, the wordmark and who is signed in (BAC-94 R-16). */
function AppBar({ email }: { email: string | null }) {
  return (
    <header className="app-bar">
      <div className="app-bar-inner">
        <MarkIcon size={28} />
        <span className="wordmark">TopicTrail</span>
        {email && (
          <p className="app-bar-account">
            <span className="visually-hidden">Signed in as </span>
            <span>{email}</span>
          </p>
        )}
      </div>
    </header>
  );
}

/**
 * In-page links to each section (BAC-94 R-16). The current section is highlighted only where
 * IntersectionObserver exists; the links work without it.
 */
function SectionNav() {
  const [current, setCurrent] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setCurrent(visible[0].target.id);
      },
      { rootMargin: '0px 0px -60% 0px' },
    );
    for (const { id } of SECTIONS) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);
  return (
    <nav className="section-nav" aria-label="Sections">
      {SECTIONS.map(({ id, label }) => (
        <a key={id} href={`#${id}`} aria-current={current === id ? 'location' : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export default PrivacyPage;
