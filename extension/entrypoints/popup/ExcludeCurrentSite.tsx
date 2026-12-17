import { useEffect, useState, type ReactNode } from 'react';
import { ExtensionStorage, NotSignedInError } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import { coveredBy, MAX_EXCLUDED_SITES, popupHost } from '../../lib/privacySettings';
import { BlockIcon } from '../../lib/ui/icons';
import Monogram from '../../lib/ui/Monogram';

interface Props {
  uid: string;
  excludedSites: string[];
  /** Only for the card's sub-line (BAC-94 R-10). */
  trackingPaused: boolean;
}

/** The "This site" card around every state below (BAC-94 R-10). */
function SiteCard({ host, sub, children }: { host: string; sub?: string; children: ReactNode }) {
  return (
    <section className="card site-card" aria-labelledby="site-heading">
      <h2 id="site-heading" className="label-caps">
        This site
      </h2>
      <div className="site-row">
        <Monogram host={host} />
        <div className="site-text">
          <p className="site-host">{host}</p>
          {sub && <p className="site-sub">{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * "Don't capture <host>" for the active tab (BAC-48 R-10, R-11). The tab's address is read once,
 * when the popup opens, through `activeTab`; only the host is kept, and it is stored only after
 * the click.
 */
function ExcludeCurrentSite({ uid, excludedSites, trackingPaused }: Props) {
  const [host, setHost] = useState<string | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => !cancelled && setHost(popupHost(tab?.url)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!host) return null;
  if (result) {
    return (
      <SiteCard host={host}>
        <p className="site-note" aria-live="polite">
          {result}
        </p>
      </SiteCard>
    );
  }
  if (coveredBy(host, excludedSites)) {
    return (
      <SiteCard host={host}>
        <p className="site-note">{host} is excluded.</p>
      </SiteCard>
    );
  }
  const sub = trackingPaused ? 'Tracking is paused.' : 'May be captured while tracking is on.';
  if (excludedSites.length >= MAX_EXCLUDED_SITES) {
    return (
      <SiteCard host={host} sub={sub}>
        <p className="site-note">
          You have {MAX_EXCLUDED_SITES} excluded sites, the most TopicTrail allows. Remove one in Privacy settings to
          exclude {host}.
        </p>
      </SiteCard>
    );
  }

  const exclude = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    let deleted: number;
    try {
      deleted = await ExtensionStorage.forAccount(uid).excludeSite(host);
    } catch (e) {
      setError(e instanceof NotSignedInError ? 'You switched accounts. Nothing was changed.' : "Couldn't exclude the site. Try again.");
      setBusy(false);
      return;
    }
    const removed =
      deleted === 0
        ? ''
        : ` ${deleted} ${deleted === 1 ? 'item' : 'items'} from ${host} waiting on this device ${deleted === 1 ? 'was' : 'were'} deleted.`;
    setResult(
      `${host} is excluded. Manage sites in Privacy settings.${removed} Items already in your account stay there. Delete them in the dashboard.`,
    );
    await sendToBackground({ type: 'sync-now' }).catch(() => undefined);
  };

  return (
    <SiteCard host={host} sub={sub}>
      <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void exclude()}>
        <BlockIcon />
        Don't capture {host}
      </button>
      {error && (
        <p className="site-note" role="alert">
          {error}
        </p>
      )}
    </SiteCard>
  );
}

export default ExcludeCurrentSite;
