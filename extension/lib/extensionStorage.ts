import { storage } from 'wxt/utils/storage';
import type { CaptureFields, PendingItem, StoredConsent, UserSettings } from './types';

export const DEFAULT_SETTINGS: UserSettings = {
  trackingPaused: true,
  archiveGeneration: 0,
  engagementThreshold: 0.1,
  excludedSites: [],
  continuationTimeSec: 0,
};

const settingsItem = storage.defineItem<UserSettings>('local:settings', { fallback: DEFAULT_SETTINGS });
const pendingItem = storage.defineItem<PendingItem[]>('local:pendingItems', { fallback: [] });
const consentItem = storage.defineItem<StoredConsent | null>('local:consent', { fallback: null });

// One promise chain serialises every read-modify-write (R-17).
let lock: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => undefined);
  return run;
}

async function readSettings(): Promise<UserSettings> {
  return { ...DEFAULT_SETTINGS, ...(await settingsItem.getValue()) };
}

export const ExtensionStorage = {
  /** Raw storage items, for watchers (popup hook, badge). */
  items: { settings: settingsItem, pending: pendingItem, consent: consentItem },

  getSettings: readSettings,

  updateSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
    return locked(async () => {
      const next = { ...(await readSettings()), ...partial };
      await settingsItem.setValue(next);
      return next;
    });
  },

  async getConsent(): Promise<StoredConsent | null> {
    return consentItem.getValue();
  },

  setConsent(consent: StoredConsent | null): Promise<void> {
    return locked(() => consentItem.setValue(consent));
  },

  /** Adds an item. Idempotent when `clientItemId` is already queued (R-16). */
  savePending(fields: CaptureFields & { clientItemId?: string }): Promise<PendingItem> {
    return locked(async () => {
      const queue = await pendingItem.getValue();
      const existing = fields.clientItemId ? queue.find((i) => i.clientItemId === fields.clientItemId) : undefined;
      if (existing) return existing;
      const { archiveGeneration } = await readSettings();
      const item: PendingItem = {
        ...fields,
        clientItemId: fields.clientItemId ?? crypto.randomUUID(),
        archiveGeneration,
      };
      await pendingItem.setValue([...queue, item]);
      return item;
    });
  },

  /** Oldest first: items are only ever appended. */
  async loadPending(): Promise<PendingItem[]> {
    return pendingItem.getValue();
  },

  removeSent(ids: string[]): Promise<void> {
    return locked(async () => {
      if (ids.length === 0) return;
      const drop = new Set(ids);
      const queue = await pendingItem.getValue();
      await pendingItem.setValue(queue.filter((i) => !drop.has(i.clientItemId)));
    });
  },

  /** Empties the queue. Used by `ConsentManager.revoke()`. */
  clearPending(): Promise<void> {
    return locked(() => pendingItem.setValue([]));
  },
};
