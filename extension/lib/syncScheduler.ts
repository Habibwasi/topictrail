// When syncs run (BAC-32 R-14, R-19): at browser start, after sign-in, when the
// popup opens, every 5 minutes, and 10 s after new items arrive. One sync at a
// time across extension contexts; failures back off 1, 2, 4 … 30 minutes.
import type { AuthSession } from './auth';
import { ExtensionStorage, NotSignedInError } from './extensionStorage';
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
  createClient(account: Account, session: AuthSession): SyncClient | null;
  sessionFor(uid: string): AuthSession | null;
  /** Schedules the next retry, or clears it with null. */
  setRetryAt(at: number | null): Promise<void>;
}

/** A write refused because the account is no longer signed in ends the run quietly. */
function signedOutIfGone(e: unknown): SyncOutcome {
  if (e instanceof NotSignedInError) return { status: 'signed-out' };
  throw e;
}

export function createSyncScheduler(deps: SchedulerDeps) {
  let itemTimer: ReturnType<typeof setTimeout> | null = null;

  async function runLocked(reason: SyncReason): Promise<SyncOutcome> {
    const account = await ExtensionStorage.getActiveAccount();
    const session = account && deps.sessionFor(account.uid);
    if (!account || !session) return { status: 'signed-out' };
    const store = ExtensionStorage.forAccount(account.uid);
    if (WAITS_FOR_BACKOFF.has(reason)) {
      const { nextAttemptAt } = await store.getSyncState();
      if (session.signal.aborted) return { status: 'signed-out' };
      if (nextAttemptAt !== null && deps.now() < nextAttemptAt) return { status: 'waiting' };
    }
    const client = deps.createClient(account, session);
    if (!client) {
      await store.updateSyncState({ lastError: 'NOT_CONFIGURED' });
      return { status: 'not-configured' };
    }
    try {
      const result = await client.syncAll();
      if (session.signal.aborted) return { status: 'signed-out' };
      await store.updateSyncState({
        failures: 0,
        nextAttemptAt: null,
        lastSyncAt: new Date(deps.now()).toISOString(),
        lastError: null,
      });
      await deps.setRetryAt(null);
      return { status: 'done', result };
    } catch (e) {
      if (session.signal.aborted) return { status: 'signed-out' };
      const error = e instanceof ApiError ? e : null;
      const code: SyncErrorCode = error?.syncCode ?? 'UNEXPECTED';
      if (code === 'SESSION_EXPIRED' || code === 'SIGNUP_CLOSED') {
        await store.updateSyncState({ lastError: code, nextAttemptAt: null });
        await deps.setRetryAt(null);
        await session.expire(code);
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
    // A new sign-in must still sync after the previous session's run releases the lock.
    return navigator.locks.request('topictrail-sync', { ifAvailable: reason !== 'sign-in' }, async (lock) =>
      lock ? runLocked(reason).catch(signedOutIfGone) : ({ status: 'busy' } as const),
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

/**
 * Whether the active account's queue grew since the last look (R-19). The first look after a
 * service-worker start has nothing to compare with, so every queued item counts as new: the
 * capture that woke the worker must still trigger a sync.
 */
export function queueGrew(seen: { uid: string; count: number } | null, uid: string, count: number): boolean {
  return count > (seen?.uid === uid ? seen.count : 0);
}

interface Alarms {
  get(name: string): Promise<unknown>;
  create(name: string, info: { periodInMinutes: number }): Promise<void>;
}

/**
 * Creates the periodic sync alarm only when it is missing (R-19). Creating it again on every
 * service-worker start would move the next run 5 minutes ahead each time, so a worker woken
 * more often than that (every capture and page check wakes it) would never sync.
 */
export async function ensurePeriodicAlarm(alarms: Alarms, name: string, minutes: number): Promise<void> {
  if (!(await alarms.get(name))) await alarms.create(name, { periodInMinutes: minutes });
}
