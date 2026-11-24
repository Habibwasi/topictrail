import { useState } from 'react';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import type { Account, FailedItem, SyncErrorCode, SyncState } from '../../lib/types';
import AccountBar from './AccountBar';
import FailedItems from './FailedItems';

interface Props {
  account: Account;
  trackingPaused: boolean;
  pendingCount: number;
  failedItems: FailedItem[];
  syncState: SyncState;
}

const SYNC_PROBLEMS: Record<SyncErrorCode, string> = {
  NOT_CONFIGURED: 'Uploading is not set up in this version of TopicTrail.',
  SESSION_EXPIRED: 'Your session has ended. Sign in again.',
  // The extension checks the server's consent instead of re-sending it (BAC-59 R-23).
  CONSENT_REQUIRED: 'TopicTrail has no consent on record for this account. Checking again shortly.',
  TRACKING_PAUSED: 'TopicTrail has tracking paused for this account. Will try again.',
  RATE_LIMITED: 'Too many uploads at once. Will try again later.',
  SERVER: 'TopicTrail is having problems. Will try again.',
  NETWORK: 'Cannot reach TopicTrail. Will try again.',
  UNEXPECTED: 'Uploading did not work. Will try again.',
};

/** The upload state in words (BAC-32 R-1, R-14). */
export function syncStatusText(pendingCount: number, syncState: SyncState): string {
  const waiting =
    pendingCount === 0
      ? 'Nothing is waiting to be uploaded.'
      : `${pendingCount} ${pendingCount === 1 ? 'item is' : 'items are'} waiting to be uploaded.`;
  return syncState.lastError ? `${waiting} ${SYNC_PROBLEMS[syncState.lastError]}` : waiting;
}

function openPrivacySettings() {
  void browser.tabs.create({ url: browser.runtime.getURL('/privacy.html') });
}

async function setTracking(on: boolean) {
  // Marks the change for the push to the server (R-17), then syncs right away.
  await ExtensionStorage.updateSettings({ trackingPaused: !on });
  await sendToBackground({ type: 'sync-now' }).catch(() => undefined);
}

/** Development builds only: queues a made-up item for the manual checks (BAC-32 validation M1). */
function addTestItem() {
  const now = new Date().toISOString();
  void ExtensionStorage.savePending({
    platform: 'WEB',
    sourceUrl: `https://example.com/test-${Date.now()}`,
    title: 'Test item',
    contentType: 'ARTICLE',
    capturedAt: now,
    events: [{ occurredAt: now, metric: 'DWELL', observedValue: 30, thresholdValue: 20, ruleVersion: 'dwell-v1' }],
  });
}

function MainScreen({ account, trackingPaused, pendingCount, failedItems, syncState }: Props) {
  // null = main view; a number = warning view showing that many waiting items (BAC-26 R-26)
  const [withdrawCount, setWithdrawCount] = useState<number | null>(null);

  const showWarning = async () => setWithdrawCount((await ExtensionStorage.loadPending()).length);

  if (withdrawCount !== null) {
    return (
      <main>
        <h1>Withdraw consent?</h1>
        <p>
          Tracking will stop and your consent will be withdrawn.{' '}
          {withdrawCount === 0 ? (
            'No items are waiting to be uploaded.'
          ) : (
            <>
              The <strong>{withdrawCount}</strong> {withdrawCount === 1 ? 'item' : 'items'} not yet uploaded will be{' '}
              <strong>permanently deleted</strong> from this browser.
            </>
          )}
        </p>
        <button type="button" onClick={() => setWithdrawCount(null)}>
          Cancel
        </button>{' '}
        <button type="button" onClick={() => void ConsentManager.revoke()}>
          Withdraw and delete
        </button>
      </main>
    );
  }

  return (
    <main>
      <h1>TopicTrail</h1>
      <AccountBar account={account} />
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={!trackingPaused}
          onChange={(e) => void setTracking(e.target.checked)}
        />
        Track what I watch and read
      </label>
      <p aria-live="polite">{trackingPaused ? 'Tracking is paused' : 'Tracking is on'}</p>
      {syncState.pauseOverrodeRemote && (
        // BAC-59 R-24: a pause from this device won over a change made elsewhere (the dashboard).
        <p role="status">
          Your pause from this device was applied after tracking was changed elsewhere. Resume if you want tracking on.{' '}
          <button type="button" onClick={() => void ExtensionStorage.dismissPauseNotice()}>
            Close
          </button>
        </p>
      )}
      <p aria-live="polite">{syncStatusText(pendingCount, syncState)}</p>
      <FailedItems items={failedItems} />
      <button type="button" onClick={openPrivacySettings}>
        Privacy settings
      </button>{' '}
      <button type="button" onClick={() => void showWarning()}>
        Withdraw consent
      </button>
      {import.meta.env.DEV && (
        <p>
          <button type="button" onClick={addTestItem}>
            Add a test item (development build)
          </button>
        </p>
      )}
    </main>
  );
}

export default MainScreen;
