// TC-E05 (docs/testing/test-cases.md, BAC-89) replayed with the real sign-in, storage,
// scheduler and sync client against the mock API: an item kept for one account uploads
// when that account signs in again, and never to another account (BAC-32 R-6, R-7).
import { beforeEach, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture } from '../test/helpers';
import { BASE_URL, createMockApi } from '../test/mockApi';
import { createAuth, SessionEnded } from './auth';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { createSyncClient } from './syncClient';
import { createSyncScheduler } from './syncScheduler';
import type { Account } from './types';

beforeEach(() => fakeBrowser.reset());

function setup() {
  const api = createMockApi();
  for (const a of [ALICE, BOB]) api.tokens.set(`token-${a.uid}`, a.uid);
  const device = { online: true, next: ALICE, session: null as Account | null };
  const start = () => {
    const auth = createAuth({
      async signIn() {
        device.session = device.next;
        return device.session;
      },
      async signOut() {
        device.session = null;
      },
      async currentAccount() {
        return device.session;
      },
      async getIdToken(_forceRefresh, uid) {
        if (device.session?.uid !== uid) throw new SessionEnded();
        return `token-${uid}`;
      },
    });
    const scheduler = createSyncScheduler({
      now: Date.now,
      sessionFor: auth.sessionFor,
      createClient: (account, session) =>
        createSyncClient({
          baseUrl: BASE_URL,
          store: ExtensionStorage.forAccount(account.uid),
          getIdToken: session.getIdToken,
          signal: session.signal,
          fetch: (input, init) => (device.online ? api.fetch(input, init) : Promise.reject(new TypeError('Failed to fetch'))),
        }),
      setRetryAt: async () => {},
    });
    return { auth, scheduler };
  };
  return { api, device, start };
}

test.each([false, true])('TC-E05: a kept item uploads once its own account signs in again (worker restarts: %s)', async (restarts) => {
  const { api, device, start } = setup();
  let { auth, scheduler } = start();
  const restart = async () => {
    if (!restarts) return;
    ({ auth, scheduler } = start());
    await auth.restore();
  };

  // Both accounts are set up and tracking; Alice is the "second account" of the test case.
  for (const account of [BOB, ALICE]) {
    device.next = account;
    expect((await auth.signIn()).status).toBe('signed-in');
    await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
    await ExtensionStorage.updateSettings({ trackingPaused: false });
    expect((await scheduler.run('sign-in')).status).toBe('done');
    if (account === BOB) await auth.signOut();
  }

  // 1. Offline capture; the sync for it fails and backs off.
  device.online = false;
  const item = await ExtensionStorage.savePending(capture(1));
  expect(await scheduler.run('item')).toEqual({ status: 'failed', code: 'NETWORK' });
  // 2. Sign out while offline.
  await restart();
  await auth.signOut();
  // 3. and 4. Online, sign in with the other account and keep the items.
  device.online = true;
  device.next = BOB;
  await restart();
  expect(await auth.signIn()).toMatchObject({ status: 'confirm-switch', previous: ALICE, waiting: 1 });
  await restart();
  expect((await auth.confirmSwitch('keep')).status).toBe('signed-in');
  expect((await scheduler.run('sign-in')).status).toBe('done');
  expect((await scheduler.run('alarm')).status).toBe('done');
  // 5. Never in the other account's library.
  expect(api.user(BOB.uid).items.size).toBe(0);
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toEqual([item]);
  // 6. Back to the first account: the item is uploaded with the sign-in sync.
  await auth.signOut();
  await restart();
  device.next = ALICE;
  expect((await auth.signIn()).status).toBe('signed-in');
  expect(await scheduler.run('sign-in')).toEqual({ status: 'done', result: { accepted: 1, rejected: 0, failed: 0 } });
  expect([...api.user(ALICE.uid).items.keys()]).toEqual([item.clientItemId]);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(api.user(BOB.uid).items.size).toBe(0);
});

test('a refused sign-up keeps the kept item and says why; it uploads once the account is allowed', async () => {
  const { api, device, start } = setup();
  const { auth, scheduler } = start();

  // Alice opts in and captures before the server has ever accepted her account.
  device.online = false;
  await auth.signIn();
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  const item = await ExtensionStorage.savePending(capture(1));
  await auth.signOut();

  // The sign-up allow-list refuses her: signed out with a notice, nothing sent or deleted.
  device.online = true;
  api.failNext({ status: 401, code: 'SIGNUP_CLOSED' }, 2);
  await auth.signIn();
  expect(await scheduler.run('sign-in')).toEqual({ status: 'failed', code: 'SIGNUP_CLOSED' });
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
  expect(await ExtensionStorage.getSignInNotice()).toBe('SIGNUP_CLOSED');
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toEqual([item]);
  expect(api.requests('POST', '/v1/sync/items')).toEqual([]);

  // Allowed now: consent, the tracking choice and the item reach the server in one sync.
  await auth.signIn();
  expect(await scheduler.run('sign-in')).toEqual({ status: 'done', result: { accepted: 1, rejected: 0, failed: 0 } });
  expect([...api.user(ALICE.uid).items.keys()]).toEqual([item.clientItemId]);
});
