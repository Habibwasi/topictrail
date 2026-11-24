import { beforeEach, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture } from '../test/helpers';
import { BASE_URL, createMockApi } from '../test/mockApi';
import { createAuth, SessionEnded } from './auth';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { createSyncClient } from './syncClient';
import { createSyncScheduler, type SyncOutcome } from './syncScheduler';
import type { Account } from './types';

beforeEach(() => fakeBrowser.reset());

test.each([200, 401])('switching accounts during a settings request (HTTP %s) cancels the old sync', async (status) => {
  const api = createMockApi();
  let session: Account | null = null;
  let next = ALICE;
  const auth = createAuth({
    async signIn() {
      session = next;
      return session;
    },
    async signOut() {
      session = null;
    },
    async currentAccount() {
      return session;
    },
    async getIdToken(_forceRefresh, uid) {
      if (session?.uid !== uid) throw new SessionEnded();
      return `token-${uid}`;
    },
  });
  api.tokens.set(`token-${ALICE.uid}`, ALICE.uid);
  api.tokens.set(`token-${BOB.uid}`, BOB.uid);

  let switchOnGet = false;
  let bobSync: Promise<SyncOutcome> | undefined;
  const scheduler = createSyncScheduler({
    now: Date.now,
    sessionFor: auth.sessionFor,
    createClient: (account, syncSession) => createSyncClient({
      baseUrl: BASE_URL,
      store: ExtensionStorage.forAccount(account.uid),
      getIdToken: syncSession.getIdToken,
      signal: syncSession.signal,
      fetch: async (input, init) => {
        const response = await api.fetch(input, init);
        if (switchOnGet && String(input).endsWith('/v1/settings') && init?.method === 'GET') {
          switchOnGet = false;
          expect(init.signal?.aborted).toBe(false);
          await auth.signOut();
          next = BOB;
          expect((await auth.signIn()).status).toBe('confirm-switch');
          expect((await auth.confirmSwitch('keep')).status).toBe('signed-in');
          bobSync = scheduler.run('sign-in');
          expect(init.signal?.aborted).toBe(true);
        }
        return response;
      },
    }),
    setRetryAt: async () => {},
  });

  await auth.signIn();
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await scheduler.run('startup');

  // Bob independently opted in and enabled tracking on another device.
  api.user(BOB.uid).consent = api.user(ALICE.uid).consent;
  api.user(BOB.uid).settings.trackingPaused = false;
  const item = await ExtensionStorage.savePending(capture(71));
  api.log.length = 0;
  if (status === 401) api.failNext({ status, code: 'UNAUTHENTICATED' }, 1, '/v1/settings');
  switchOnGet = true;

  expect(await scheduler.run('popup')).toEqual({ status: 'signed-out' });
  expect(await bobSync).toMatchObject({ status: 'done' });
  expect(api.log.map((r) => [r.method, r.path, r.headers.authorization])).toEqual([
    // Alice's synced consent is checked first (BAC-59 R-22).
    ['GET', '/v1/consent', `Bearer token-${ALICE.uid}`],
    ['GET', '/v1/settings', `Bearer token-${ALICE.uid}`],
    ['GET', '/v1/settings', `Bearer token-${BOB.uid}`],
  ]);
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toEqual([item]);
  expect(api.user(BOB.uid).items.size).toBe(0);
  expect(await ExtensionStorage.getActiveAccount()).toEqual(BOB);
  expect(await ExtensionStorage.getSignInNotice()).toBeNull();
});

