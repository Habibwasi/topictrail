import { storage, type StorageItemKey } from 'wxt/utils/storage';
import type { ServerUserSettings } from './apiTypes';
import type { Account, CaptureFields, FailedItem, PendingItem, PendingSwitch, StoredConsent, SyncState, UserSettings } from './types';

export const DEFAULT_SETTINGS: UserSettings = {
  trackingPaused: true,
  archiveGeneration: 0,
  engagementThreshold: 0.1,
  excludedSites: [],
  continuationTimeSec: 5,
};

export const DEFAULT_SYNC_STATE: SyncState = {
  settingsDirty: false,
  failures: 0,
  nextAttemptAt: null,
  lastSyncAt: null,
  lastError: null,
  serverUpdatedAt: null,
  settingsBaseUpdatedAt: null,
  pauseOverrodeRemote: false,
};

/** Thrown when something needs an account but nobody is signed in (BAC-32 R-8). */
export class NotSignedInError extends Error {
  constructor() {
    super('Not signed in');
    this.name = 'NotSignedInError';
  }
}

// Device-wide keys. Everything else lives under `local:acct:<uid>:` (BAC-32 R-6).
const activeAccountItem = storage.defineItem<Account | null>('local:activeAccount', { fallback: null });
const lastAccountItem = storage.defineItem<Account | null>('local:lastAccount', { fallback: null });
/**
 * The switch warning waiting for an answer (R-7). Session storage: it outlives the
 * popup (which closes during Google sign-in) and the service worker, not the browser.
 */
const pendingSwitchItem = storage.defineItem<PendingSwitch | null>('session:pendingSwitch', { fallback: null });
/** Shown on the sign-in screen after the session ended by itself (R-10). */
const signInNoticeItem = storage.defineItem<'SESSION_EXPIRED' | null>('local:signInNotice', { fallback: null });

type AccountKeyName = 'settings' | 'pendingItems' | 'consent' | 'failedItems' | 'syncState' | 'epoch';
const ACCOUNT_KEY_NAMES: readonly AccountKeyName[] = ['settings', 'pendingItems', 'consent', 'failedItems', 'syncState', 'epoch'];

export function accountKey(uid: string, name: AccountKeyName): StorageItemKey {
  return `local:acct:${uid}:${name}`;
}

// A browser-managed lock is shared by extension pages and the service worker.
// A module-local promise chain cannot coordinate those separate JS contexts.
// Future content scripts must send writes to the extension background context:
// web-platform locks in a content script belong to the host page's origin.
async function locked<T>(fn: () => Promise<T>): Promise<T> {
  return await navigator.locks.request('topictrail-storage-write', fn);
}

/**
 * A write for `uid`: checked against the active account inside the lock, so a
 * sync or popup action that started for an account cannot recreate its data after
 * a sign-out, switch or deletion (BAC-32 privacy review).
 */
async function write<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  return locked(async () => {
    if ((await activeAccountItem.getValue())?.uid !== uid) throw new NotSignedInError();
    return fn();
  });
}

async function get<T>(uid: string, name: AccountKeyName, fallback: T): Promise<T> {
  return (await storage.getItem<T>(accountKey(uid, name))) ?? fallback;
}

function set<T>(uid: string, name: AccountKeyName, value: T): Promise<void> {
  return storage.setItem(accountKey(uid, name), value);
}

/** Storage for one account. Writes take the shared lock; `*Unlocked` helpers run inside it. */
function accountStore(uid: string) {
  const readSettings = async (): Promise<UserSettings> => ({
    ...DEFAULT_SETTINGS,
    ...(await get<Partial<UserSettings>>(uid, 'settings', {})),
  });
  const readSyncState = async (): Promise<SyncState> => ({
    ...DEFAULT_SYNC_STATE,
    ...(await get<Partial<SyncState>>(uid, 'syncState', {})),
  });
  const readEpoch = () => get<number>(uid, 'epoch', 0);
  /** Capture permission changed (consent, pause, excluded sites): earlier capture checks are void. */
  const bumpEpoch = async () => set(uid, 'epoch', (await readEpoch()) + 1);
  const permissionsOf = (s: UserSettings) => JSON.stringify([s.trackingPaused, s.excludedSites]);
  const append = async (fields: CaptureFields & { clientItemId?: string }): Promise<PendingItem> => {
    const queue = await readPending();
    const existing = fields.clientItemId ? queue.find((i) => i.clientItemId === fields.clientItemId) : undefined;
    if (existing) return existing;
    const { archiveGeneration } = await readSettings();
    const item: PendingItem = {
      ...fields,
      clientItemId: fields.clientItemId ?? crypto.randomUUID(),
      archiveGeneration,
    };
    await set(uid, 'pendingItems', [...queue, item]);
    return item;
  };
  /**
   * Inside the lock: a pause choice made on this device, marked for the settings push
   * together with the server version it was made against (BAC-32 R-17, BAC-59 R-24).
   * A new choice also closes the "pause applied over a change made elsewhere" notice.
   */
  const markPauseChoice = async () => {
    const state = await readSyncState();
    await set(uid, 'syncState', {
      ...state,
      settingsDirty: true,
      settingsBaseUpdatedAt: state.serverUpdatedAt,
      pauseOverrodeRemote: false,
    });
  };
  /** Inside the lock: `trackingPaused` on, marked for the settings push. */
  const pauseTracking = async () => {
    const before = await readSettings();
    await set(uid, 'settings', { ...before, trackingPaused: true });
    await markPauseChoice();
    if (!before.trackingPaused) await bumpEpoch();
  };
  const readPending = () => get<PendingItem[]>(uid, 'pendingItems', []);
  const readFailed = () => get<FailedItem[]>(uid, 'failedItems', []);

  return {
    uid,

    getSettings: readSettings,

    /**
     * A change made on this device. Changing `trackingPaused` marks it for the
     * settings push (BAC-32 R-17).
     */
    updateSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
      return write(uid, async () => {
        const before = await readSettings();
        const next = { ...before, ...partial };
        await set(uid, 'settings', next);
        if (permissionsOf(next) !== permissionsOf(before)) await bumpEpoch();
        if ('trackingPaused' in partial) await markPauseChoice();
        return next;
      });
    },

    /**
     * Settings from the server (BAC-32 R-18). The local `trackingPaused` wins while
     * a local change is not pushed yet (BAC-26 decision 4). Remembers the server's
     * `updatedAt` (BAC-59 R-24).
     */
    applyServerSettings(server: UserSettings & Partial<Pick<ServerUserSettings, 'updatedAt'>>): Promise<UserSettings> {
      return write(uid, async () => {
        const [local, state] = await Promise.all([readSettings(), readSyncState()]);
        if (server.updatedAt) await set(uid, 'syncState', { ...state, serverUpdatedAt: server.updatedAt });
        const next: UserSettings = {
          engagementThreshold: server.engagementThreshold,
          continuationTimeSec: server.continuationTimeSec,
          excludedSites: [...server.excludedSites],
          archiveGeneration: server.archiveGeneration,
          trackingPaused: state.settingsDirty ? local.trackingPaused : server.trackingPaused,
        };
        await set(uid, 'settings', next);
        if (permissionsOf(next) !== permissionsOf(local)) await bumpEpoch();
        return next;
      });
    },

    /** Clears the push flag, unless the value changed again since it was sent. */
    markSettingsPushed(sent: Pick<UserSettings, 'trackingPaused'>): Promise<void> {
      return write(uid, async () => {
        const [local, state] = await Promise.all([readSettings(), readSyncState()]);
        if (local.trackingPaused === sent.trackingPaused) {
          await set(uid, 'syncState', { ...state, settingsDirty: false });
        }
      });
    },

    /**
     * Drops an unpushed pause choice in favour of the server's value (BAC-59 R-24),
     * unless the user changed it again since `sent` was read.
     */
    dropPauseChoice(sent: Pick<UserSettings, 'trackingPaused'>): Promise<void> {
      return write(uid, async () => {
        const [local, state] = await Promise.all([readSettings(), readSyncState()]);
        if (local.trackingPaused === sent.trackingPaused) {
          await set(uid, 'syncState', { ...state, settingsDirty: false });
        }
      });
    },

    /** Closes the popup's "pause applied over a change made elsewhere" notice (BAC-59 R-24). */
    dismissPauseNotice(): Promise<void> {
      return write(uid, async () => set(uid, 'syncState', { ...(await readSyncState()), pauseOverrodeRemote: false }));
    },

    /** Pause, then new consent, in one locked step on this account (no switch can slip in between). */
    giveConsent(consent: StoredConsent): Promise<void> {
      return write(uid, async () => {
        await pauseTracking();
        await set(uid, 'consent', consent);
        await bumpEpoch();
      });
    },

    /** Pause, mark consent withdrawn and empty the queue, in one locked step on this account. */
    withdrawConsent(): Promise<void> {
      return write(uid, async () => {
        await pauseTracking();
        const stored = await get<StoredConsent | null>(uid, 'consent', null);
        if (stored && !stored.record.revokedAt) {
          await set(uid, 'consent', { record: { ...stored.record, revokedAt: new Date().toISOString() }, synced: false });
          await bumpEpoch();
        }
        await set(uid, 'pendingItems', []);
        await set(uid, 'failedItems', []);
      });
    },

    /**
     * Consent was withdrawn on the server from elsewhere (the dashboard, BAC-59 R-22).
     * In one locked step: consent revoked and already synced (nothing is sent), tracking
     * paused without a push (the server is paused already), queue and "couldn't upload"
     * list deleted. `sent` is the consent the check started from; a consent given again
     * meanwhile is left alone.
     */
    withdrawnElsewhere(sent: StoredConsent): Promise<boolean> {
      return write(uid, async () => {
        const stored = await get<StoredConsent | null>(uid, 'consent', null);
        if (!stored || JSON.stringify(stored.record) !== JSON.stringify(sent.record)) return false;
        const before = await readSettings();
        await set(uid, 'settings', { ...before, trackingPaused: true });
        await set(uid, 'syncState', { ...(await readSyncState()), settingsDirty: false, pauseOverrodeRemote: false });
        if (!stored.record.revokedAt) {
          await set(uid, 'consent', { record: { ...stored.record, revokedAt: new Date().toISOString() }, synced: true });
        }
        await bumpEpoch();
        await set(uid, 'pendingItems', []);
        await set(uid, 'failedItems', []);
        return true;
      });
    },

    getConsent(): Promise<StoredConsent | null> {
      return get<StoredConsent | null>(uid, 'consent', null);
    },

    setConsent(consent: StoredConsent | null): Promise<void> {
      return write(uid, async () => {
        await set(uid, 'consent', consent);
        await bumpEpoch();
      });
    },

    /** Marks consent as known to the server, unless it changed while it was being sent. */
    markConsentSynced(sent: StoredConsent): Promise<void> {
      return write(uid, async () => {
        const current = await get<StoredConsent | null>(uid, 'consent', null);
        if (current && JSON.stringify(current.record) === JSON.stringify(sent.record)) {
          await set(uid, 'consent', { ...current, synced: true });
        }
      });
    },

    /** Adds an item. Idempotent when `clientItemId` is already queued (BAC-26 R-16). */
    savePending(fields: CaptureFields & { clientItemId?: string }): Promise<PendingItem> {
      return write(uid, () => append(fields));
    },

    getEpoch: readEpoch,

    /**
     * Saves what `build` returns, checking the capture permission and writing in one locked
     * step. `null` when `epoch` is stale (consent, pause or exclusions changed since the check
     * that allowed the capture) or when `build` refuses.
     */
    savePendingIf(
      epoch: number,
      build: (now: { consent: StoredConsent | null; settings: UserSettings }) => CaptureFields | null,
    ): Promise<PendingItem | null> {
      return write(uid, async () => {
        if ((await readEpoch()) !== epoch) return null;
        const fields = build({ consent: await get<StoredConsent | null>(uid, 'consent', null), settings: await readSettings() });
        return fields && append(fields);
      });
    },

    /** Oldest first: items are only ever appended. */
    loadPending: readPending,

    removeSent(ids: string[]): Promise<void> {
      return write(uid, async () => {
        if (ids.length === 0) return;
        const drop = new Set(ids);
        await set(uid, 'pendingItems', (await readPending()).filter((i) => !drop.has(i.clientItemId)));
      });
    },

    /** Empties the queue. Used by `ConsentManager.revoke()`. */
    clearPending(): Promise<void> {
      return write(uid, () => set(uid, 'pendingItems', []));
    },

    /** Moves items the server keeps refusing as invalid out of the queue (BAC-32 R-15). */
    moveToFailed(ids: string[]): Promise<void> {
      return write(uid, async () => {
        if (ids.length === 0) return;
        const move = new Set(ids);
        const queue = await readPending();
        const failedAt = new Date().toISOString();
        const moved = queue.filter((i) => move.has(i.clientItemId)).map((item) => ({ item, failedAt }));
        await set(uid, 'pendingItems', queue.filter((i) => !move.has(i.clientItemId)));
        await set(uid, 'failedItems', [...(await readFailed()), ...moved]);
      });
    },

    loadFailed: readFailed,

    /** Deletes items from the "couldn't upload" list; no ids deletes them all. */
    deleteFailed(ids?: string[]): Promise<void> {
      return write(uid, async () => {
        if (!ids) return set(uid, 'failedItems', []);
        const drop = new Set(ids);
        await set(uid, 'failedItems', (await readFailed()).filter((f) => !drop.has(f.item.clientItemId)));
      });
    },

    getSyncState: readSyncState,

    updateSyncState(partial: Partial<SyncState>): Promise<SyncState> {
      return write(uid, async () => {
        const next = { ...(await readSyncState()), ...partial };
        await set(uid, 'syncState', next);
        return next;
      });
    },
  };
}

export type AccountStore = ReturnType<typeof accountStore>;

/** The store of the signed-in account, or `null`. */
async function activeStore(): Promise<AccountStore | null> {
  const account = await activeAccountItem.getValue();
  return account ? accountStore(account.uid) : null;
}

async function requireActive(): Promise<AccountStore> {
  const store = await activeStore();
  if (!store) throw new NotSignedInError();
  return store;
}

export const ExtensionStorage = {
  /** Storage of a given account, used by the sync client so a switch mid-sync cannot mix accounts. */
  forAccount: accountStore,

  // ---- Accounts (BAC-32 R-5 to R-8) ----

  getActiveAccount(): Promise<Account | null> {
    return activeAccountItem.getValue();
  },

  /** The account that was signed in last, also after sign-out (for the switch warning, R-7). */
  getLastAccount(): Promise<Account | null> {
    return lastAccountItem.getValue();
  },

  /** Makes `account` the signed-in one, or signs out with `null`. Data of every account is kept. */
  setActiveAccount(account: Account | null): Promise<void> {
    return locked(async () => {
      if (account) {
        await lastAccountItem.setValue(account);
      }
      await activeAccountItem.setValue(account);
    });
  },

  getPendingSwitch(): Promise<PendingSwitch | null> {
    return pendingSwitchItem.getValue();
  },

  setPendingSwitch(value: PendingSwitch | null): Promise<void> {
    return pendingSwitchItem.setValue(value);
  },

  getSignInNotice(): Promise<'SESSION_EXPIRED' | null> {
    return signInNoticeItem.getValue();
  },

  setSignInNotice(notice: 'SESSION_EXPIRED' | null): Promise<void> {
    return signInNoticeItem.setValue(notice);
  },

  /** Items of `uid` not uploaded yet: the queue plus the "couldn't upload" list. */
  async waitingCountFor(uid: string): Promise<number> {
    const store = accountStore(uid);
    const [pending, failed] = await Promise.all([store.loadPending(), store.loadFailed()]);
    return pending.length + failed.length;
  },

  /** Deletes everything stored for `uid` on this device (R-7 "Delete them"). */
  deleteAccountData(uid: string): Promise<void> {
    return locked(async () => {
      if ((await activeAccountItem.getValue())?.uid === uid) throw new Error('Cannot delete the active account');
      await storage.removeItems(ACCOUNT_KEY_NAMES.map((n) => accountKey(uid, n)));
      const last = await lastAccountItem.getValue();
      if (last?.uid === uid) await lastAccountItem.setValue(null);
    });
  },

  /**
   * Calls `cb` when the active account, a pending switch, or any of the active
   * account's stored values change.
   * Returns a function that stops watching.
   */
  watchActive(cb: () => void): () => void {
    let stopKeys: Array<() => void> = [];
    const watchKeys = (account: Account | null) => {
      stopKeys.forEach((stop) => stop());
      stopKeys = account ? ACCOUNT_KEY_NAMES.map((n) => storage.watch(accountKey(account.uid, n), () => cb())) : [];
    };
    const stopAccount = activeAccountItem.watch((account) => {
      watchKeys(account);
      cb();
    });
    const stopSwitch = pendingSwitchItem.watch(() => cb());
    void activeAccountItem.getValue().then(watchKeys);
    return () => {
      stopAccount();
      stopSwitch();
      stopKeys.forEach((stop) => stop());
    };
  },

  // ---- The signed-in account (BAC-26 API) ----

  /** Settings of the signed-in account; paused defaults when nobody is signed in (R-8). */
  async getSettings(): Promise<UserSettings> {
    const store = await activeStore();
    return store ? store.getSettings() : { ...DEFAULT_SETTINGS };
  },

  async updateSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
    return (await requireActive()).updateSettings(partial);
  },

  async getConsent(): Promise<StoredConsent | null> {
    const store = await activeStore();
    return store ? store.getConsent() : null;
  },

  async giveConsent(consent: StoredConsent): Promise<void> {
    return (await requireActive()).giveConsent(consent);
  },

  async withdrawConsent(): Promise<void> {
    return (await requireActive()).withdrawConsent();
  },

  async setConsent(consent: StoredConsent | null): Promise<void> {
    return (await requireActive()).setConsent(consent);
  },

  /** Refuses with `NotSignedInError` when nobody is signed in (R-8). */
  async savePending(fields: CaptureFields & { clientItemId?: string }): Promise<PendingItem> {
    return (await requireActive()).savePending(fields);
  },

  async loadPending(): Promise<PendingItem[]> {
    const store = await activeStore();
    return store ? store.loadPending() : [];
  },

  async removeSent(ids: string[]): Promise<void> {
    return (await requireActive()).removeSent(ids);
  },

  async clearPending(): Promise<void> {
    return (await requireActive()).clearPending();
  },

  async loadFailed(): Promise<FailedItem[]> {
    const store = await activeStore();
    return store ? store.loadFailed() : [];
  },

  async deleteFailed(ids?: string[]): Promise<void> {
    return (await requireActive()).deleteFailed(ids);
  },

  async getSyncState(): Promise<SyncState> {
    const store = await activeStore();
    return store ? store.getSyncState() : { ...DEFAULT_SYNC_STATE };
  },

  async dismissPauseNotice(): Promise<void> {
    return (await requireActive()).dismissPauseNotice();
  },
};
