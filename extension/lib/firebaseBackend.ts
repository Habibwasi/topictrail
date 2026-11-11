// Real sign-in (BAC-32 R-2 to R-4): Chrome's identity API opens Google's window,
// and the Firebase SDK's extension build (no remote code, Manifest V3-safe) turns
// the Google ID token into a Firebase session and keeps it fresh.
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithCredential, signOut } from 'firebase/auth/web-extension';
import { SessionEnded, SignInCancelled, type AuthBackend } from './auth';
import type { FirebaseConfig } from './config';
import { googleAuthUrl, idTokenFromRedirect } from './googleOAuth';

/** The parts of `chrome.identity` sign-in needs, passed in for tests. */
export interface IdentityApi {
  launchWebAuthFlow(details: { url: string; interactive: boolean }): Promise<string | undefined>;
  getRedirectURL(): string;
}

/** Firebase error codes after which the user has to sign in again. */
const SESSION_OVER = new Set(['auth/user-token-expired', 'auth/user-disabled', 'auth/invalid-user-token', 'auth/user-not-found']);

export function createFirebaseBackend(config: FirebaseConfig, googleClientId: string, identity: IdentityApi): AuthBackend {
  const auth = getAuth(initializeApp(config));

  return {
    async signIn() {
      const nonce = crypto.randomUUID();
      let redirect: string | undefined;
      try {
        redirect = await identity.launchWebAuthFlow({
          url: googleAuthUrl(googleClientId, identity.getRedirectURL(), nonce),
          interactive: true,
        });
      } catch {
        // Chrome rejects when the user closes the window.
        throw new SignInCancelled();
      }
      const idToken = idTokenFromRedirect(redirect, nonce);
      const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
      return { uid: user.uid, email: user.email ?? '' };
    },

    signOut: () => signOut(auth),

    async currentAccount() {
      await auth.authStateReady();
      const user = auth.currentUser;
      return user ? { uid: user.uid, email: user.email ?? '' } : null;
    },

    async getIdToken(forceRefresh, uid) {
      await auth.authStateReady();
      const user = auth.currentUser;
      if (user?.uid !== uid) throw new SessionEnded();
      try {
        return await user.getIdToken(forceRefresh);
      } catch (e) {
        const code = (e as { code?: unknown }).code;
        throw typeof code === 'string' && SESSION_OVER.has(code) ? new SessionEnded() : e;
      }
    },
  };
}
