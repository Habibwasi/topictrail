// The Google part of sign-in (BAC-32 R-2): the URL for `launchWebAuthFlow` and
// reading the ID token from the redirect. Pure functions, so they are unit-tested.
import { SignInCancelled } from './auth';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export function googleAuthUrl(clientId: string, redirectUri: string, nonce: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'id_token',
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    nonce,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params}`;
}

/** Decodes a JWT payload. Does not verify the signature: Firebase and the server do that. */
export function jwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Not a JWT');
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  return JSON.parse(atob(base64)) as Record<string, unknown>;
}

/**
 * Takes the Google ID token from the redirect URL and checks that its nonce is ours.
 * Throws `SignInCancelled` when there is no token (the user stopped or Google refused).
 */
export function idTokenFromRedirect(redirectUrl: string | undefined, nonce: string): string {
  if (!redirectUrl) throw new SignInCancelled();
  const fragment = new URLSearchParams(new URL(redirectUrl).hash.slice(1));
  const idToken = fragment.get('id_token');
  if (!idToken) throw new SignInCancelled();
  if (jwtPayload(idToken).nonce !== nonce) throw new Error('Nonce mismatch');
  return idToken;
}
