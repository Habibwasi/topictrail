import { useEffect, useState } from 'react';
import { ExtensionStorage, NotSignedInError } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import { coveredBy, MAX_EXCLUDED_SITES, popupHost } from '../../lib/privacySettings';

interface Props {
  uid: string;
  excludedSites: string[];
}

/**
 * "Don't capture <host>" for the active tab (BAC-48 R-10, R-11). The tab's address is read once,
 * when the popup opens, through `activeTab`; only the host is kept, and it is stored only after
 * the click.
 */
function ExcludeCurrentSite({ uid, excludedSites }: Props) {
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

  if (result) return <p aria-live="polite">{result}</p>;
  if (!host) return null;
  if (coveredBy(host, excludedSites)) return <p>{host} is excluded.</p>;
  if (excludedSites.length >= MAX_EXCLUDED_SITES) {
    return (
      <p>
        You have {MAX_EXCLUDED_SITES} excluded sites, the most TopicTrail allows. Remove one in Privacy settings to
        exclude {host}.
      </p>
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
    <>
      <p>
        <button type="button" disabled={busy} onClick={() => void exclude()}>
          Don't capture {host}
        </button>
      </p>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export default ExcludeCurrentSite;
