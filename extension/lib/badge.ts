import { isActive } from './consentManager';
import { ExtensionStorage } from './extensionStorage';

/** Toolbar badge: green "ON" while tracking, nothing while paused (R-11, NFR-9). */
export async function updateBadge(trackingPaused: boolean): Promise<void> {
  await browser.action.setBadgeText({ text: trackingPaused ? '' : 'ON' });
  if (!trackingPaused) {
    await browser.action.setBadgeBackgroundColor({ color: '#1a7f37' });
  }
}

/**
 * Missing or outdated consent always takes precedence over the saved toggle.
 * Signed out reads as paused defaults, so the badge is off (BAC-32 R-8).
 */
export async function refreshBadge(): Promise<void> {
  const [settings, consent] = await Promise.all([
    ExtensionStorage.getSettings(),
    ExtensionStorage.getConsent(),
  ]);
  await updateBadge(settings.trackingPaused || !isActive(consent));
}
