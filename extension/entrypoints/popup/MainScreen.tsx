import { useState } from 'react';
import { dashboardUrl } from '../../lib/config';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';
import type { Account, ContentType, FailedItem, SyncState } from '../../lib/types';
import { ExternalLinkIcon, ShieldIcon } from '../../lib/ui/icons';
import WithdrawWarning from '../../components/WithdrawWarning';
import AccountMenu, { openPrivacySettings, signOut } from './AccountMenu';
import ExcludeCurrentSite from './ExcludeCurrentSite';
import Header from './Header';
import StatusCard from './StatusCard';

interface Props {
  account: Account;
  trackingPaused: boolean;
  excludedSites: string[];
  allowedTypes: ContentType[];
  pendingCount: number;
  failedItems: FailedItem[];
  syncState: SyncState;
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

function MainScreen({ account, trackingPaused, excludedSites, allowedTypes, pendingCount, failedItems, syncState }: Props) {
  // null = main view; a number = warning view showing that many waiting items (BAC-26 R-26)
  const [withdrawCount, setWithdrawCount] = useState<number | null>(null);
  // The dashboard is one of the extension's own origins, so opening it is never captured (BAC-49 Decision 10).
  const library = dashboardUrl();

  // Withdrawal deletes the queue and the "couldn't upload" list, so both are counted (BAC-26 R-26).
  const showWarning = async () => {
    const [pending, failed] = await Promise.all([ExtensionStorage.loadPending(), ExtensionStorage.loadFailed()]);
    setWithdrawCount(pending.length + failed.length);
  };

  if (withdrawCount !== null) {
    return (
      <div className="screen">
        <Header />
        <main className="screen-body intro-body">
          <WithdrawWarning
            count={withdrawCount}
            headingLevel="h1"
            onCancel={() => setWithdrawCount(null)}
            onConfirm={() => void ConsentManager.revoke()}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="screen">
      <Header wordmarkIsHeading>
        <AccountMenu account={account} onWithdraw={() => void showWarning()} />
      </Header>
      <main className="screen-body main-body">
        <StatusCard
          trackingPaused={trackingPaused}
          allowedTypes={allowedTypes}
          pendingCount={pendingCount}
          failedItems={failedItems}
          syncState={syncState}
        />
        <ExcludeCurrentSite uid={account.uid} excludedSites={excludedSites} trackingPaused={trackingPaused} />
        <footer className="main-footer">
          {library && (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => void browser.tabs.create({ url: library })}
            >
              Open my library
              <ExternalLinkIcon />
            </button>
          )}
          <div className="footer-links">
            <button type="button" className="btn btn-quiet" onClick={openPrivacySettings}>
              <ShieldIcon />
              Privacy settings
            </button>
            <button type="button" className="btn btn-quiet muted" onClick={signOut}>
              Sign out
            </button>
          </div>
          {import.meta.env.DEV && (
            <button type="button" className="btn-dev" onClick={addTestItem}>
              Add a test item (development build)
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}

export default MainScreen;
