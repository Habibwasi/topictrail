// Whether capture may happen right now (BAC-8 R-1). Runs in the background.
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import type { ContentType, UserSettings } from './types';
import { isUrlAllowed } from './urlRules';

/**
 * `isCaptureAllowed(url)` (class diagram): signed in, consent for the type, tracking on,
 * URL allowed (R-1). Returns the settings so callers use the same snapshot.
 */
export async function isCaptureAllowed(url: string, type: ContentType): Promise<UserSettings | null> {
  if (!(await ExtensionStorage.getActiveAccount())) return null;
  if (!(await ConsentManager.isAllowed(type))) return null;
  const settings = await ExtensionStorage.getSettings();
  if (settings.trackingPaused) return null;
  return isUrlAllowed(url, settings.excludedSites) ? settings : null;
}
