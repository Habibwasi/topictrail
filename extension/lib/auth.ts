// Sign-in, sign-out and the account switch (BAC-32 R-1 to R-8, R-10).
// The identity provider sits behind `AuthBackend`, so this logic is tested
// without Firebase or Chrome (R-24). Nothing here logs tokens or errors.
import { ExtensionStorage } from './extensionStorage';
import type { Account } from './types';

/** The user closed Google's window or picked nothing. */
export class SignInCancelled extends Error {
  constructor() {
    super('Sign-in cancelled');
    this.name = 'SignInCancelled';
  }
}

/** This build has no sign-in configured (see `.env.example`). */
export class AuthNotConfigured extends Error {
  constructor() {
    super('Sign-in is not configured');
    this.name = 'AuthNotConfigured';
  }
}

/** The session is over for good (signed out, revoked, disabled). Other token errors are temporary. */
export class SessionEnded extends Error {
  constructor() {
    super('Session ended');
    this.name = 'SessionEnded';
  }
}

/** One way of signing in: Firebase with Google, or the dev-only test token (R-20). */
export interface AuthBackend {
  /** Interactive sign-in. Throws `SignInCancelled` when the user gives up. */
  signIn(): Promise<Account>;
  signOut(): Promise<void>;
  /** The session that survived a restart, if any (R-3). */
  currentAccount(): Promise<Account | null>;
  /**
   * A valid ID token; `true` forces a refresh (R-4). Throws `SessionEnded` when the
   * session is over; any other error (e.g. offline) is temporary.
   */
  getIdToken(forceRefresh: boolean): Promise<string>;
}

export type SignInResult =
  | { status: 'signed-in'; account: Account }
  /** R-7: another account has items waiting here; the user must choose first. */
  | { status: 'confirm-switch'; account: Account; previous: Account; waiting: number }
  | { status: 'cancelled' }
  | { status: 'error'; reason: 'NOT_CONFIGURED' | 'FAILED' };

export type SwitchChoice = 'keep' | 'delete' | 'cancel';

export function createAuth(backend: AuthBackend) {
  async function activate(account: Account): Promise<SignInResult> {
    await ExtensionStorage.setPendingSwitch(null);
    await ExtensionStorage.setSignInNotice(null);
    await ExtensionStorage.setActiveAccount(account);
    return { status: 'signed-in', account };
  }

  return {
    async signIn(): Promise<SignInResult> {
      let account: Account;
      try {
        account = await backend.signIn();
      } catch (e) {
        if (e instanceof SignInCancelled) return { status: 'cancelled' };
        if (e instanceof AuthNotConfigured) return { status: 'error', reason: 'NOT_CONFIGURED' };
        return { status: 'error', reason: 'FAILED' };
      }
      const previous = await ExtensionStorage.getLastAccount();
      if (previous && previous.uid !== account.uid) {
        const waiting = await ExtensionStorage.waitingCountFor(previous.uid);
        if (waiting > 0) {
          // Signed in with the backend, but not active until the user chose (R-7).
          await ExtensionStorage.setPendingSwitch({ account, previous, waiting });
          return { status: 'confirm-switch', account, previous, waiting };
        }
      }
      return activate(account);
    },

    /** The answer to the switch warning: keep or delete the other account's items, or cancel. */
    async confirmSwitch(choice: SwitchChoice): Promise<SignInResult> {
      const pending = await ExtensionStorage.getPendingSwitch();
      if (!pending) return { status: 'error', reason: 'FAILED' };
      if (choice === 'cancel') {
        await ExtensionStorage.setPendingSwitch(null);
        await backend.signOut();
        return { status: 'cancelled' };
      }
      if (choice === 'delete') await ExtensionStorage.deleteAccountData(pending.previous.uid);
      return activate(pending.account);
    },

    /** R-5: ends the session and stops capturing; the account's data stays. */
    async signOut(): Promise<void> {
      await ExtensionStorage.setPendingSwitch(null);
      await ExtensionStorage.setActiveAccount(null);
      await backend.signOut();
    },

    /** R-10: the server no longer accepts the session. Shown as signed out; data stays. */
    async expireSession(): Promise<void> {
      await ExtensionStorage.setPendingSwitch(null);
      await ExtensionStorage.setSignInNotice('SESSION_EXPIRED');
      await ExtensionStorage.setActiveAccount(null);
      await backend.signOut();
    },

    /**
     * Brings the stored active account and the backend's session in line, after a
     * browser or service-worker start. A session still waiting for the switch answer
     * (R-7) is kept; any other unconfirmed session is ended.
     */
    async restore(): Promise<Account | null> {
      const [session, active, pending] = await Promise.all([
        backend.currentAccount(),
        ExtensionStorage.getActiveAccount(),
        ExtensionStorage.getPendingSwitch(),
      ]);
      if (session && active && session.uid === active.uid) return active;
      if (session && !active && pending?.account.uid === session.uid) return null;
      if (pending) await ExtensionStorage.setPendingSwitch(null);
      if (active) await ExtensionStorage.setActiveAccount(null);
      if (session) await backend.signOut();
      return null;
    },

    getIdToken: (forceRefresh: boolean) => backend.getIdToken(forceRefresh),
  };
}

export type Auth = ReturnType<typeof createAuth>;
