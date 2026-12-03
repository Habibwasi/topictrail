import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture } from '../test/helpers';
import { AuthNotConfigured, createAuth, SessionEnded, SignInCancelled, type AuthBackend } from './auth';
import { accountFromToken, createDevTokenBackend } from './devTokenBackend';
import { ExtensionStorage } from './extensionStorage';
import { googleAuthUrl, idTokenFromRedirect } from './googleOAuth';
import type { Account } from './types';

/** A fake identity provider: `next` is who signs in, or an error. */
function fakeBackend() {
  const state = { session: null as Account | null, next: ALICE as Account | Error, signOuts: 0 };
  const backend: AuthBackend = {
    async signIn() {
      if (state.next instanceof Error) throw state.next;
      state.session = state.next;
      return state.next;
    },
    async signOut() {
      state.session = null;
      state.signOuts += 1;
    },
    currentAccount: async () => state.session,
    async getIdToken(force) {
      if (!state.session) throw new SessionEnded();
      return `token-${state.session.uid}${force ? '-fresh' : ''}`;
    },
  };
  return { backend, state };
}

/** Base64url JWT with the given payload (unsigned; only the payload is read). */
function jwt(payload: object): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'none' })}.${b64(payload)}.sig`;
}

let consoleSpies: Array<ReturnType<typeof vi.spyOn>>;

beforeEach(() => {
  fakeBrowser.reset();
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
});

afterEach(() => {
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled(); // R-3, R-11
  vi.restoreAllMocks();
});

// ---- Sign-in and sign-out (R-1 to R-5) ----

test('sign-in makes the account active', async () => {
  const { backend } = fakeBackend();
  const auth = createAuth(backend);
  expect(await auth.signIn()).toEqual({ status: 'signed-in', account: ALICE });
  expect(await ExtensionStorage.getActiveAccount()).toEqual(ALICE);
});

test('a cancelled Google window leaves the user signed out', async () => {
  const { backend, state } = fakeBackend();
  state.next = new SignInCancelled();
  expect(await createAuth(backend).signIn()).toEqual({ status: 'cancelled' });
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
});

test('a build without sign-in config, or any other failure, reports a reason without details', async () => {
  const { backend, state } = fakeBackend();
  state.next = new AuthNotConfigured();
  expect(await createAuth(backend).signIn()).toEqual({ status: 'error', reason: 'NOT_CONFIGURED' });
  state.next = new Error('secret-token-xyz');
  const result = await createAuth(backend).signIn();
  expect(result).toEqual({ status: 'error', reason: 'FAILED' });
  expect(JSON.stringify(result)).not.toContain('secret');
});

test('getIdToken comes from the backend, with a forced refresh on request', async () => {
  const { backend } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  const session = auth.sessionFor(ALICE.uid)!;
  expect(await session.getIdToken(false)).toBe('token-uid-alice');
  expect(await session.getIdToken(true)).toBe('token-uid-alice-fresh');
});

test('sign-out ends the session and keeps the account data', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.signOut();
  expect(state.session).toBeNull();
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
});

test('an expired session signs out, keeps data and leaves a notice for the sign-in screen', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.sessionFor(ALICE.uid)!.expire();
  expect(state.session).toBeNull();
  expect(await ExtensionStorage.getSignInNotice()).toBe('SESSION_EXPIRED');
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
  await auth.signIn();
  expect(await ExtensionStorage.getSignInNotice()).toBeNull();
});

test('a refused sign-up signs out with its own notice (BAC-42 R-19)', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await auth.sessionFor(ALICE.uid)!.expire('SIGNUP_CLOSED');
  expect(state.session).toBeNull();
  expect(await ExtensionStorage.getSignInNotice()).toBe('SIGNUP_CLOSED');
});

test('an old session cannot expire a new sign-in to the same account', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  const oldSession = auth.sessionFor(ALICE.uid)!;
  await auth.signOut();
  await auth.signIn();
  await oldSession.expire();
  await expect(oldSession.getIdToken(true)).rejects.toMatchObject({ name: 'AbortError' });
  expect(await auth.sessionFor(ALICE.uid)!.getIdToken(false)).toBe('token-uid-alice');
  expect(state.session).toEqual(ALICE);
  expect(await ExtensionStorage.getSignInNotice()).toBeNull();
});

// ---- Switching accounts (R-6, R-7) ----

test('a different account with items waiting must be confirmed first', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.savePending(capture(2));
  await auth.signOut();
  state.next = BOB;
  expect(await auth.signIn()).toEqual({ status: 'confirm-switch', account: BOB, previous: ALICE, waiting: 2 });
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
});

test('Keep them: the new account becomes active, the old items stay for their owner', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.signOut();
  state.next = BOB;
  await auth.signIn();
  expect(await auth.confirmSwitch('keep')).toEqual({ status: 'signed-in', account: BOB });
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
});

test('Delete them: the old account\'s data is removed before the new one is active', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.signOut();
  state.next = BOB;
  await auth.signIn();
  await auth.confirmSwitch('delete');
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(0);
  expect(await ExtensionStorage.getActiveAccount()).toEqual(BOB);
});

test('Cancel signs the new account out again and activates nobody', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.signOut();
  state.next = BOB;
  await auth.signIn();
  expect(await auth.confirmSwitch('cancel')).toEqual({ status: 'cancelled' });
  expect(state.session).toBeNull();
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
});

test('no warning for the same account, or when the other account has nothing waiting', async () => {
  const { backend, state } = fakeBackend();
  const auth = createAuth(backend);
  await auth.signIn();
  await ExtensionStorage.savePending(capture(1));
  await auth.signOut();
  expect((await auth.signIn()).status).toBe('signed-in');
  await ExtensionStorage.removeSent((await ExtensionStorage.loadPending()).map((i) => i.clientItemId));
  await auth.signOut();
  state.next = BOB;
  expect((await auth.signIn()).status).toBe('signed-in');
});

// ---- Restart (R-3) ----

test('restore keeps a matching session and active account', async () => {
  const { backend } = fakeBackend();
  await createAuth(backend).signIn();
  expect(await createAuth(backend).restore()).toEqual(ALICE);
  expect(await ExtensionStorage.getActiveAccount()).toEqual(ALICE);
});

test('restore signs out when the session is gone, keeping the data', async () => {
  const { backend, state } = fakeBackend();
  await createAuth(backend).signIn();
  await ExtensionStorage.savePending(capture(1));
  state.session = null;
  expect(await createAuth(backend).restore()).toBeNull();
  expect(await ExtensionStorage.getActiveAccount()).toBeNull();
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
});

test('a switch warning survives a service-worker restart until it is answered', async () => {
  const { backend, state } = fakeBackend();
  await createAuth(backend).signIn();
  await ExtensionStorage.savePending(capture(1));
  await createAuth(backend).signOut();
  state.next = BOB;
  await createAuth(backend).signIn();
  const restarted = createAuth(backend);
  expect(await restarted.restore()).toBeNull();
  expect(state.session).toEqual(BOB);
  expect((await ExtensionStorage.getPendingSwitch())?.waiting).toBe(1);
  expect(await restarted.confirmSwitch('keep')).toEqual({ status: 'signed-in', account: BOB });
  expect(await ExtensionStorage.getPendingSwitch()).toBeNull();
});

test('restore ends a session whose account switch was never confirmed', async () => {
  const { backend, state } = fakeBackend();
  state.session = BOB;
  expect(await createAuth(backend).restore()).toBeNull();
  expect(state.session).toBeNull();
});

// ---- Google redirect (R-2) ----

test('the Google URL asks for an ID token with our client, redirect and nonce', () => {
  const url = new URL(googleAuthUrl('client-1', 'https://abc.chromiumapp.org/', 'n-1'));
  expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    client_id: 'client-1',
    response_type: 'id_token',
    redirect_uri: 'https://abc.chromiumapp.org/',
    nonce: 'n-1',
  });
});

test('the ID token is read from the redirect and its nonce is checked', () => {
  const token = jwt({ sub: '1', nonce: 'n-1' });
  expect(idTokenFromRedirect(`https://abc.chromiumapp.org/#id_token=${token}&authuser=0`, 'n-1')).toBe(token);
  expect(() => idTokenFromRedirect(`https://abc.chromiumapp.org/#id_token=${token}`, 'other')).toThrow('Nonce');
  expect(() => idTokenFromRedirect('https://abc.chromiumapp.org/#error=access_denied', 'n-1')).toThrow(SignInCancelled);
  expect(() => idTokenFromRedirect(undefined, 'n-1')).toThrow(SignInCancelled);
});

// ---- Dev test token (R-20) ----

test('the test token gives the account from its payload and survives a restart', async () => {
  const token = jwt({ user_id: 'uid-test', email: 'test@example.com' });
  expect(accountFromToken(token)).toEqual({ uid: 'uid-test', email: 'test@example.com' });
  const backend = createDevTokenBackend(token);
  await expect(backend.getIdToken(false, 'uid-test')).rejects.toBeInstanceOf(SessionEnded);
  await backend.signIn();
  expect(await createDevTokenBackend(token).currentAccount()).toEqual({ uid: 'uid-test', email: 'test@example.com' });
  expect(await backend.getIdToken(true, 'uid-test')).toBe(token);
  await expect(backend.getIdToken(false, 'other-uid')).rejects.toBeInstanceOf(SessionEnded);
  await backend.signOut();
  expect(await backend.currentAccount()).toBeNull();
});
