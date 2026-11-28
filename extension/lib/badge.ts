import { isActive } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { scopeWords } from './privacySettings';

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
  const active = isActive(consent);
  await updateBadge(settings.trackingPaused || !active);
  // The tooltip names the state and the scope, never captured content (BAC-48 R-7).
  const title = !active
    ? 'TopicTrail: no consent'
    : settings.trackingPaused
      ? 'TopicTrail: tracking paused'
      : `TopicTrail: tracking on (${scopeWords(consent!.record.allowedTypes)})`;
  await browser.action.setTitle({ title });
}
