import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, capture, signInAs } from '../test/helpers';
import { BASE_URL, createMockApi, type MockApi } from '../test/mockApi';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { createSyncClient } from './syncClient';
import { backoffMs, createSyncScheduler, ensurePeriodicAlarm, ITEM_DELAY_MS, queueGrew, type SchedulerDeps } from './syncScheduler';

const MIN = 60_000;
let api: MockApi;
let clock: number;
let retryAt: Array<number | null>;
let sessionExpired: number;
let expireNotice: string | undefined;

function scheduler(overrides: Partial<SchedulerDeps> = {}) {
  return createSyncScheduler({
    now: () => clock,
    sessionFor: () => ({
      signal: new AbortController().signal,
      getIdToken: async () => 'token-alice',
      expire: async (notice) => { sessionExpired += 1; expireNotice = notice; },
    }),
    createClient: (account, session) =>
      createSyncClient({
        baseUrl: BASE_URL,
        fetch: api.fetch,
        getIdToken: session.getIdToken,
        signal: session.signal,
        store: ExtensionStorage.forAccount(account.uid),
      }),
    setRetryAt: async (at) => {
      retryAt.push(at);
    },
    ...overrides,
  });
}

const uploads = () => api.requests('POST', '/v1/sync/items').length;

beforeEach(async () => {
  fakeBrowser.reset();
  api = createMockApi();
  api.tokens.set('token-alice', ALICE.uid);
  clock = Date.UTC(2026, 10, 3);
  retryAt = [];
  sessionExpired = 0;
  expireNotice = undefined;
  await signInAs(ALICE);
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
});

afterEach(() => {
  vi.useRealTimers();
});

test('a sync uploads the queue and records success', async () => {
  await ExtensionStorage.savePending(capture(1));
  const outcome = await scheduler().run('startup');
  expect(outcome).toEqual({ status: 'done', result: { accepted: 1, rejected: 0, failed: 0 } });
  expect(await ExtensionStorage.getSyncState()).toMatchObject({ failures: 0, lastError: null, nextAttemptAt: null });
  expect(retryAt).toEqual([null]);
});

test('nothing is sent while signed out', async () => {
  await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.setActiveAccount(null);
  expect(await scheduler().run('alarm')).toEqual({ status: 'signed-out' });
  expect(api.log).toHaveLength(0);
});

test('a build without API URL reports "not configured"', async () => {
  expect(await scheduler({ createClient: () => null }).run('startup')).toEqual({ status: 'not-configured' });
  expect((await ExtensionStorage.getSyncState()).lastError).toBe('NOT_CONFIGURED');
});

test('the delay grows 1, 2, 4 … up to 30 minutes and respects Retry-After', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => backoffMs(n) / MIN)).toEqual([1, 2, 4, 8, 16, 30, 30, 30]);
  expect(backoffMs(1, 300) / MIN).toBe(5);
});

test('failures back off, automatic triggers wait, and a success resets the delay', async () => {
  await ExtensionStorage.savePending(capture(1));
  const s = scheduler();
  api.failNext('network', 3);

  expect(await s.run('startup')).toEqual({ status: 'failed', code: 'NETWORK' });
  expect(retryAt.at(-1)).toBe(clock + 1 * MIN);
  expect(await s.run('alarm')).toEqual({ status: 'waiting' });
  expect(await s.run('item')).toEqual({ status: 'waiting' });

  clock += 1 * MIN;
  expect((await s.run('retry')).status).toBe('failed');
  expect(retryAt.at(-1)).toBe(clock + 2 * MIN);
  clock += 2 * MIN;
  expect((await s.run('alarm')).status).toBe('failed');
  expect(retryAt.at(-1)).toBe(clock + 4 * MIN);
  expect((await ExtensionStorage.getSyncState()).failures).toBe(3);

  // The user opening the popup does not wait.
  expect((await s.run('popup')).status).toBe('done');
  expect(await ExtensionStorage.getSyncState()).toMatchObject({ failures: 0, nextAttemptAt: null, lastError: null });
  expect(await ExtensionStorage.loadPending()).toEqual([]);
});

test('Retry-After sets at least that delay', async () => {
  await ExtensionStorage.savePending(capture(1));
  api.failNext({ status: 429, code: 'RATE_LIMITED', headers: { 'Retry-After': '600' } }, 1, '/v1/sync/items');
  await scheduler().run('startup');
  expect(retryAt.at(-1)).toBe(clock + 10 * MIN);
  expect((await ExtensionStorage.getSyncState()).lastError).toBe('RATE_LIMITED');
});

test('an expired session signs out once and schedules no retry', async () => {
  await ExtensionStorage.savePending(capture(1));
  const s = scheduler({
    createClient: (account) =>
      createSyncClient({ baseUrl: BASE_URL, fetch: api.fetch, getIdToken: async () => 'revoked', store: ExtensionStorage.forAccount(account.uid) }),
  });
  expect(await s.run('alarm')).toEqual({ status: 'failed', code: 'SESSION_EXPIRED' });
  expect(sessionExpired).toBe(1);
  expect(retryAt).toEqual([null]);
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toHaveLength(1);
});

test('a refused sign-up signs out with its own notice and schedules no retry (BAC-42 R-19)', async () => {
  await ExtensionStorage.savePending(capture(1));
  api.failNext({ status: 401, code: 'SIGNUP_CLOSED' }, 2);
  expect(await scheduler().run('alarm')).toEqual({ status: 'failed', code: 'SIGNUP_CLOSED' });
  expect(sessionExpired).toBe(1);
  expect(expireNotice).toBe('SIGNUP_CLOSED');
  expect(retryAt).toEqual([null]);
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toHaveLength(1);
});

test('two simultaneous triggers give one sync', async () => {
  await ExtensionStorage.savePending(capture(1));
  const [a, b] = await Promise.all([scheduler().run('popup'), scheduler().run('alarm')]);
  expect([a.status, b.status].sort()).toEqual(['busy', 'done']);
  expect(api.requests('GET', '/v1/settings').length + api.requests('PATCH', '/v1/settings').length).toBe(1);
});

test('several new items within 10 s give one sync', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const s = scheduler();
  for (let i = 0; i < 3; i++) {
    await ExtensionStorage.savePending(capture(i));
    s.noteNewItem();
    vi.advanceTimersByTime(3_000);
  }
  expect(uploads()).toBe(0);
  vi.advanceTimersByTime(ITEM_DELAY_MS);
  vi.useRealTimers();
  await vi.waitFor(async () => expect(await ExtensionStorage.loadPending()).toEqual([]));
  expect(uploads()).toBe(1);
});

test('queueGrew: the first look after a worker start counts queued items as new (R-19)', () => {
  expect(queueGrew(null, 'alice', 1)).toBe(true);
  expect(queueGrew(null, 'alice', 0)).toBe(false);
  expect(queueGrew({ uid: 'alice', count: 1 }, 'alice', 1)).toBe(false);
  expect(queueGrew({ uid: 'alice', count: 1 }, 'alice', 2)).toBe(true);
  expect(queueGrew({ uid: 'bob', count: 3 }, 'alice', 1)).toBe(true);
});

test('ensurePeriodicAlarm keeps an existing alarm instead of pushing it back (R-19)', async () => {
  await fakeBrowser.alarms.create('topictrail-sync', { when: 123_000, periodInMinutes: 5 });
  await ensurePeriodicAlarm(fakeBrowser.alarms, 'topictrail-sync', 5);
  expect((await fakeBrowser.alarms.get('topictrail-sync'))?.scheduledTime).toBe(123_000);

  await fakeBrowser.alarms.clear('topictrail-sync');
  await ensurePeriodicAlarm(fakeBrowser.alarms, 'topictrail-sync', 5);
  expect((await fakeBrowser.alarms.get('topictrail-sync'))?.periodInMinutes).toBe(5);
});
