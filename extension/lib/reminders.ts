// Tracking reminders (BAC-48 R-23 to R-26): a Chrome notification at the chosen interval while
// tracking is on. Checked on the sync alarm and at start-up, not on an alarm of its own (R-25).
import { isActive } from './consentManager';
import { scopeWords } from './privacySettings';
import type { AccountStore } from './extensionStorage';
import type { ContentType, StoredConsent, UserSettings } from './types';

export const REMINDER_ID = 'topictrail-reminder';

export interface NotificationOptions {
  type: 'basic';
  iconUrl: string;
  title: string;
  message: string;
  buttons: { title: string }[];
}

/** R-23: no captured content, URL, site or email; only the allowed types from the consent record. */
export function reminderOptions(types: readonly ContentType[]): NotificationOptions {
  return {
    type: 'basic',
    iconUrl: '/icon/128.png',
    title: 'TopicTrail is tracking',
    message: `It captures the ${scopeWords(types)} you engage with. Click to open privacy settings.`,
    buttons: [{ title: 'Privacy settings' }],
  };
}

/** R-26: a reminder may be shown only with active consent for the current version and tracking on. */
export function mayRemind(consent: StoredConsent | null, settings: Pick<UserSettings, 'trackingPaused'>): boolean {
  return isActive(consent) && !settings.trackingPaused;
}

/**
 * Shows the reminder if it is due for this account (R-23 to R-26). `markReminderShown` decides
 * due-ness inside the account lock, so two checks at the same due time show one notice (R-25).
 * Returns whether a notice was shown.
 */
export async function checkReminder(
  store: Pick<AccountStore, 'getConsent' | 'getSettings' | 'markReminderShown'>,
  notify: (id: string, options: NotificationOptions) => Promise<unknown>,
  now = Date.now(),
): Promise<boolean> {
  const [consent, settings] = await Promise.all([store.getConsent(), store.getSettings()]);
  if (!mayRemind(consent, settings)) return false;
  if (!(await store.markReminderShown(now))) return false;
  await notify(REMINDER_ID, reminderOptions(consent!.record.allowedTypes));
  return true;
}

/** R-23: a click on the reminder or its button opens the privacy page and closes the notice. */
export async function onReminderClick(
  id: string,
  api: { openPrivacyPage: () => Promise<unknown>; clear: (id: string) => Promise<unknown> },
): Promise<void> {
  if (id !== REMINDER_ID) return;
  await Promise.all([api.openPrivacyPage(), api.clear(id)]);
}
