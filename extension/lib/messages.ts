// Popup → service worker. Sign-in runs in the service worker because the popup
// closes as soon as Google's window takes focus (BAC-32 R-2).
import type { SignInResult, SwitchChoice } from './auth';

export type BackgroundRequest =
  | { type: 'sign-in' }
  | { type: 'confirm-switch'; choice: SwitchChoice }
  | { type: 'sign-out' }
  | { type: 'sync-now' };

export type BackgroundResponse<R extends BackgroundRequest> = R extends { type: 'sign-in' | 'confirm-switch' }
  ? SignInResult
  : { ok: true };

export function sendToBackground<R extends BackgroundRequest>(request: R): Promise<BackgroundResponse<R>> {
  return browser.runtime.sendMessage(request) as Promise<BackgroundResponse<R>>;
}
