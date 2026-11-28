import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, capture, signInAs } from '../test/helpers';
import { CONSENT_VERSION } from './consentVersion';
import { ExtensionStorage } from './extensionStorage';
import { checkReminder, mayRemind, onReminderClick, REMINDER_ID, reminderOptions } from './reminders';
import type { ContentType, StoredConsent } from './types';

const DAY_MS = 86_400_000;

const consent = (allowedTypes: ContentType[] = ['VIDEO', 'ARTICLE'], version = CONSENT_VERSION): StoredConsent => ({
  record: { consentVersion: version, allowedTypes, givenAt: '2026-01-01T00:00:00Z', revokedAt: null },
  synced: true,
});

const store = () => ExtensionStorage.forAccount(ALICE.uid);
const notify = vi.fn(async () => undefined);
const check = (day: number) => checkReminder(store(), notify, day * DAY_MS);

beforeEach(async () => {
  fakeBrowser.reset();
  notify.mockClear();
  await signInAs(ALICE);
  await ExtensionStorage.giveConsent(consent());
});

test('R-26: mayRemind needs active consent for the current version and tracking on', () => {
  const on = { trackingPaused: false };
  expect(mayRemind(consent(), on)).toBe(true);
  expect(mayRemind(consent(), { trackingPaused: true })).toBe(false);
  expect(mayRemind(null, on)).toBe(false);
  expect(mayRemind(consent(['VIDEO'], 'draft-0'), on)).toBe(false);
  const revoked = consent();
  revoked.record.revokedAt = '2026-02-01T00:00:00Z';
  expect(mayRemind(revoked, on)).toBe(false);
});

test('R-23, R-30: the notice names only the allowed types, never captured content', async () => {
  await ExtensionStorage.savePending({ ...capture(1), title: 'Secret title', sourceUrl: 'https://bank.com/secret' });
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  expect(await check(7)).toBe(true);
  expect(notify).toHaveBeenCalledTimes(1);
  const [id, options] = notify.mock.calls[0] as unknown as [string, ReturnType<typeof reminderOptions>];
  expect(id).toBe(REMINDER_ID);
  expect(options).toEqual({
    type: 'basic',
    iconUrl: '/icon/128.png',
    title: 'TopicTrail is tracking',
    message: 'It captures the videos and web pages you engage with. Click to open privacy settings.',
    buttons: [{ title: 'Privacy settings' }],
  });
  const text = JSON.stringify(options);
  for (const secret of ['Secret title', 'bank.com', ALICE.email]) expect(text).not.toContain(secret);
  expect(reminderOptions(['VIDEO']).message).toBe('It captures the videos you engage with. Click to open privacy settings.');
});

test('R-24, R-26: no reminder while paused; resuming starts a new interval', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await ExtensionStorage.updateSettings({ trackingPaused: true }, 3 * DAY_MS);
  expect(await check(8)).toBe(false);
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 9 * DAY_MS);
  expect(await check(15)).toBe(false);
  expect(await check(16)).toBe(true);
  expect(notify).toHaveBeenCalledTimes(1);
});

test('R-26: no reminder when signed out, without consent, or with an outdated consent version', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await ExtensionStorage.giveConsent(consent(['VIDEO'], 'draft-0'));
  expect(await check(8)).toBe(false);
  await fakeBrowser.storage.local.remove(`acct:${ALICE.uid}:consent`);
  expect(await check(8)).toBe(false);
  await ExtensionStorage.giveConsent(consent());
  await ExtensionStorage.setActiveAccount(null);
  expect(await check(8).catch(() => false)).toBe(false); // the store refuses a signed-out account
  expect(notify).not.toHaveBeenCalled();
});

test('R-25: two checks at the same due time show one notice; missed periods show one', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  const both = await Promise.all([check(21), check(21)]);
  expect(both.filter(Boolean)).toHaveLength(1);
  expect(notify).toHaveBeenCalledTimes(1);
  expect((await store().getReminder()).nextDueAt).toBe(28 * DAY_MS);
});

test('R-24: an interval change from weekly to daily at day 2 is due at day 3', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await store().setReminderInterval(1, 2 * DAY_MS);
  expect(await check(2.9)).toBe(false);
  expect(await check(3)).toBe(true);
});

test('R-24: tracking on with no reminder stored starts the count at the first check', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await fakeBrowser.storage.local.remove(`acct:${ALICE.uid}:reminder`);
  expect(await check(10)).toBe(false);
  expect(await check(16.9)).toBe(false);
  expect(await check(17)).toBe(true);
});

test('R-23: a click on the reminder opens the privacy page and clears it; other ids are ignored', async () => {
  const api = { openPrivacyPage: vi.fn(async () => undefined), clear: vi.fn(async () => true) };
  await onReminderClick('other', api);
  expect(api.openPrivacyPage).not.toHaveBeenCalled();
  await onReminderClick(REMINDER_ID, api);
  expect(api.openPrivacyPage).toHaveBeenCalledTimes(1);
  expect(api.clear).toHaveBeenCalledWith(REMINDER_ID);
});
