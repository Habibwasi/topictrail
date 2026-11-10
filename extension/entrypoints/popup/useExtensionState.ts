import { useEffect, useState } from 'react';
import { isActive } from '../../lib/consentManager';
import { DEFAULT_SYNC_STATE, ExtensionStorage } from '../../lib/extensionStorage';
import type { Account, FailedItem, PendingSwitch, SyncState } from '../../lib/types';

export interface ExtensionState {
  loading: boolean;
  account: Account | null;
  pendingSwitch: PendingSwitch | null;
  notice: 'SESSION_EXPIRED' | null;
  hasConsent: boolean;
  trackingPaused: boolean;
  pendingCount: number;
  failedItems: FailedItem[];
  syncState: SyncState;
}

const INITIAL: ExtensionState = {
  loading: true,
  account: null,
  pendingSwitch: null,
  notice: null,
  hasConsent: false,
  trackingPaused: true,
  pendingCount: 0,
  failedItems: [],
  syncState: DEFAULT_SYNC_STATE,
};

/** Reads the signed-in account and its data, and re-renders when any of it changes. */
export function useExtensionState(): ExtensionState {
  const [state, setState] = useState<ExtensionState>(INITIAL);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [account, pendingSwitch, notice, settings, consent, pending, failedItems, syncState] = await Promise.all([
        ExtensionStorage.getActiveAccount(),
        ExtensionStorage.getPendingSwitch(),
        ExtensionStorage.getSignInNotice(),
        ExtensionStorage.getSettings(),
        ExtensionStorage.getConsent(),
        ExtensionStorage.loadPending(),
        ExtensionStorage.loadFailed(),
        ExtensionStorage.getSyncState(),
      ]);
      if (cancelled) return;
      setState({
        loading: false,
        account,
        pendingSwitch,
        notice,
        hasConsent: isActive(consent),
        trackingPaused: settings.trackingPaused,
        pendingCount: pending.length,
        failedItems,
        syncState,
      });
    };
    void load();
    const stop = ExtensionStorage.watchActive(() => void load());
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  return state;
}
