// Whether capture may happen right now (BAC-8 R-1). Runs in the background.
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import type { ContentType, UserSettings } from './types';
import { isUrlAllowed } from './urlRules';

/** Why capture is not allowed; shown in development logs so a tester knows what to fix. */
export type CaptureBlock = 'SIGNED_OUT' | 'NO_CONSENT' | 'TRACKING_PAUSED' | 'EXCLUDED';

/** `uid` and `epoch` tie an allowed check to the account and permission state it was made in. */
export type CaptureDecision = { allowed: true; settings: UserSettings; uid: string; epoch: number } | { allowed: false; reason: CaptureBlock };

/** Signed in, consent for the type, tracking on, URL allowed (R-1), checked in that order. */
export async function decideCapture(url: string, type: ContentType): Promise<CaptureDecision> {
  const account = await ExtensionStorage.getActiveAccount();
  if (!account) return { allowed: false, reason: 'SIGNED_OUT' };
  const epoch = await ExtensionStorage.forAccount(account.uid).getEpoch(); // read first: a later change makes the save fail
  if (!(await ConsentManager.isAllowed(type))) return { allowed: false, reason: 'NO_CONSENT' };
  const settings = await ExtensionStorage.getSettings();
  if (settings.trackingPaused) return { allowed: false, reason: 'TRACKING_PAUSED' };
  if (!isUrlAllowed(url, settings.excludedSites)) return { allowed: false, reason: 'EXCLUDED' };
  return { allowed: true, settings, uid: account.uid, epoch };
}

/**
 * `isCaptureAllowed(url)` (class diagram): the settings when capture is allowed, so callers
 * use the same snapshot; null otherwise.
 */
export async function isCaptureAllowed(url: string, type: ContentType): Promise<UserSettings | null> {
  const decision = await decideCapture(url, type);
  return decision.allowed ? decision.settings : null;
}
