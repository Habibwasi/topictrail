// DEV-TEST-TOKEN: development builds only (BAC-32 R-20). Signs in with a fixed
// Firebase ID token from `WXT_DEV_TEST_ID_TOKEN`, for demos and manual tests while
// real sign-in is not available. `scripts/check-production-build.mjs` fails the
// build if this file's marker or the token ends up in a production build.
import { storage } from 'wxt/utils/storage';
import { SessionEnded, type AuthBackend } from './auth';
import { jwtPayload } from './googleOAuth';
import type { Account } from './types';

/** Searched for in production builds; must never appear there. */
export const DEV_TEST_TOKEN_MARKER = 'topictrail-dev-test-token';

/** Reads the account from the token's `user_id` (Firebase) or `sub`, and `email`. */
export function accountFromToken(token: string): Account {
  const payload = jwtPayload(token);
  const uid = String(payload.user_id ?? payload.sub ?? '');
  if (!uid) throw new Error('Test token has no user id');
  return { uid, email: String(payload.email ?? 'test user') };
}

export function createDevTokenBackend(token: string): AuthBackend {
  const account = accountFromToken(token);
  // Defined here, not at module level, so production builds can drop this whole file.
  const sessionItem = storage.defineItem<boolean>(`local:${DEV_TEST_TOKEN_MARKER}-session`, { fallback: false });
  return {
    async signIn() {
      await sessionItem.setValue(true);
      return account;
    },
    signOut: () => sessionItem.setValue(false),
    async currentAccount() {
      return (await sessionItem.getValue()) ? account : null;
    },
    async getIdToken(_forceRefresh, uid) {
      if (uid !== account.uid || !(await sessionItem.getValue())) throw new SessionEnded();
      return token;
    },
  };
}
