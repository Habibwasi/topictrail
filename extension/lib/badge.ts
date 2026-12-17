import { isActive } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { scopeWords } from './privacySettings';

/** The toolbar icon: the green TopicTrail mark while tracking, the grey one otherwise (BAC-94 R-20, R-21). */
export const ICON_ON = { 16: '/icon/16.png', 32: '/icon/32.png', 48: '/icon/48.png' } as const;
export const ICON_PAUSED = { 16: '/icon-paused/16.png', 32: '/icon-paused/32.png', 48: '/icon-paused/48.png' } as const;
/** The brand green (BAC-94 R-21; was #1a7f37). */
export const BADGE_COLOUR = '#17694F';

/** Toolbar badge: green "ON" while tracking, nothing while paused (R-11, NFR-9), and the icon to match. */
export async function updateBadge(trackingPaused: boolean): Promise<void> {
  await browser.action.setBadgeText({ text: trackingPaused ? '' : 'ON' });
  if (!trackingPaused) {
    await browser.action.setBadgeBackgroundColor({ color: BADGE_COLOUR });
  }
  // Last, and never fatal: the icon is decoration, and a failure here must not keep the badge
  // text, which R-11 requires, from being right.
  try {
    await browser.action.setIcon({ path: trackingPaused ? ICON_PAUSED : ICON_ON });
  } catch {
    // The manifest's green icon stays; the badge still shows the state.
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
