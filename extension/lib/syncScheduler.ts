// When syncs run (BAC-32 R-14, R-19): at browser start, after sign-in, when the
// popup opens, every 5 minutes, and 10 s after new items arrive. One sync at a
// time across extension contexts; failures back off 1, 2, 4 … 30 minutes.
import { ExtensionStorage } from './extensionStorage';
import { ApiError, type SyncClient, type UploadResult } from './syncClient';
import type { Account, SyncErrorCode } from './types';

export const PERIOD_MINUTES = 5;
export const ITEM_DELAY_MS = 10_000;
const MINUTE = 60_000;
const MAX_DELAY_MINUTES = 30;

export type SyncReason = 'startup' | 'sign-in' | 'popup' | 'alarm' | 'retry' | 'item';

/** Automatic triggers wait out the backoff; the others are the user acting, or the retry itself. */
const WAITS_FOR_BACKOFF: ReadonlySet<SyncReason> = new Set(['alarm', 'item']);

export type SyncOutcome =
  | { status: 'done'; result: UploadResult | null }
  | { status: 'failed'; code: SyncErrorCode }
  | { status: 'signed-out' | 'waiting' | 'busy' | 'not-configured' };

/** The delay after `failures` failed syncs in a row, at least `Retry-After`. */
export function backoffMs(failures: number, retryAfterSec: number | null = null): number {
  const minutes = Math.min(MAX_DELAY_MINUTES, 2 ** Math.max(0, failures - 1));
  return Math.max(minutes * MINUTE, (retryAfterSec ?? 0) * 1000);
}

export interface SchedulerDeps {
  now(): number;
  /** A client for this account, or null when the build has no API URL. */
  createClient(account: Account): SyncClient | null;
  /** Called when the server no longer accepts the session (R-10). */
  onSessionExpired(): Promise<void>;
  /** Schedules the next retry, or clears it with null. */
  setRetryAt(at: number | null): Promise<void>;
}

export function createSyncScheduler(deps: SchedulerDeps) {
  let itemTimer: ReturnType<typeof setTimeout> | null = null;

  async function runLocked(account: Account): Promise<SyncOutcome> {
    const client = deps.createClient(account);
    const store = ExtensionStorage.forAccount(account.uid);
    if (!client) {
      await store.updateSyncState({ lastError: 'NOT_CONFIGURED' });
      return { status: 'not-configured' };
    }
    try {
      const result = await client.syncAll();
      await store.updateSyncState({
        failures: 0,
        nextAttemptAt: null,
        lastSyncAt: new Date(deps.now()).toISOString(),
        lastError: null,
      });
      await deps.setRetryAt(null);
      return { status: 'done', result };
    } catch (e) {
      const error = e instanceof ApiError ? e : null;
      const code: SyncErrorCode = error?.syncCode ?? 'UNEXPECTED';
      if (code === 'SESSION_EXPIRED') {
        await store.updateSyncState({ lastError: code, nextAttemptAt: null });
        await deps.setRetryAt(null);
        await deps.onSessionExpired();
        return { status: 'failed', code };
      }
      const failures = (await store.getSyncState()).failures + 1;
      const nextAttemptAt = deps.now() + backoffMs(failures, error?.retryAfterSec ?? null);
      await store.updateSyncState({ failures, nextAttemptAt, lastError: code });
      await deps.setRetryAt(nextAttemptAt);
      return { status: 'failed', code };
    }
  }

  async function run(reason: SyncReason): Promise<SyncOutcome> {
    const account = await ExtensionStorage.getActiveAccount();
    if (!account) return { status: 'signed-out' };
    if (WAITS_FOR_BACKOFF.has(reason)) {
      const { nextAttemptAt } = await ExtensionStorage.forAccount(account.uid).getSyncState();
      if (nextAttemptAt !== null && deps.now() < nextAttemptAt) return { status: 'waiting' };
    }
    // One sync at a time, across the popup and the service worker (R-19).
    return navigator.locks.request('topictrail-sync', { ifAvailable: true }, async (lock) =>
      lock ? runLocked(account) : ({ status: 'busy' } as const),
    );
  }

  return {
    run,

    /** A new item reached the queue: sync once, 10 s after the first of a burst (R-19). */
    noteNewItem(): void {
      if (itemTimer) return;
      itemTimer = setTimeout(() => {
        itemTimer = null;
        void run('item');
      }, ITEM_DELAY_MS);
    },
  };
}

export type SyncScheduler = ReturnType<typeof createSyncScheduler>;
