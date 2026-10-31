import { useState } from 'react';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';

interface Props {
  trackingPaused: boolean;
}

function openPrivacySettings() {
  void browser.tabs.create({ url: browser.runtime.getURL('/privacy.html') });
}

function MainScreen({ trackingPaused }: Props) {
  // null = main view; a number = warning view showing that many waiting items (R-26)
  const [pendingCount, setPendingCount] = useState<number | null>(null);

  const showWarning = async () => setPendingCount((await ExtensionStorage.loadPending()).length);

  if (pendingCount !== null) {
    return (
      <main>
        <h1>Withdraw consent?</h1>
        <p>
          Tracking will stop and your consent will be withdrawn.{' '}
          {pendingCount === 0 ? (
            'No items are waiting to be uploaded.'
          ) : (
            <>
              The <strong>{pendingCount}</strong> {pendingCount === 1 ? 'item' : 'items'} not yet uploaded will be{' '}
              <strong>permanently deleted</strong> from this browser.
            </>
          )}
        </p>
        <button type="button" onClick={() => setPendingCount(null)}>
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
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={!trackingPaused}
          onChange={(e) => void ExtensionStorage.updateSettings({ trackingPaused: !e.target.checked })}
        />
        Track what I watch and read
      </label>
      <p aria-live="polite">{trackingPaused ? 'Tracking is paused' : 'Tracking is on'}</p>
      <button type="button" onClick={openPrivacySettings}>
        Privacy settings
      </button>{' '}
      <button type="button" onClick={() => void showWarning()}>
        Withdraw consent
      </button>
    </main>
  );
}

export default MainScreen;
