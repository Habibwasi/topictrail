import { beforeEach, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture, signInAs } from '../test/helpers';
import { ConsentManager } from './consentManager';
import { CONSENT_VERSION } from './consentVersion';
import { ExtensionStorage } from './extensionStorage';
import type { CaptureFields } from './types';

const item: CaptureFields = {
  platform: 'WEB',
  sourceUrl: 'https://example.com/a',
  title: 'A',
  contentType: 'ARTICLE',
  capturedAt: new Date().toISOString(),
  events: [
    {
      occurredAt: new Date().toISOString(),
      metric: 'DWELL',
      observedValue: 30,
      thresholdValue: 20,
      ruleVersion: 'dwell-v1',
    },
  ],
};

beforeEach(async () => {
  fakeBrowser.reset();
  await signInAs();
});

test('no stored consent: nothing is allowed', async () => {
  expect(await ConsentManager.isAllowed('VIDEO')).toBe(false);
  expect(await ConsentManager.isAllowed('ARTICLE')).toBe(false);
  expect(await ConsentManager.hasActiveConsent()).toBe(false);
});

test('requestOptIn([]) returns false and stores nothing', async () => {
  expect(await ConsentManager.requestOptIn([])).toBe(false);
  expect(await ExtensionStorage.getConsent()).toBeNull();
});

test('requestOptIn with an unknown type returns false', async () => {
  // @ts-expect-error testing invalid input
  expect(await ConsentManager.requestOptIn(['PODCAST'])).toBe(false);
  expect(await ExtensionStorage.getConsent()).toBeNull();
});

test('requestOptIn(["VIDEO"]) allows VIDEO only', async () => {
  expect(await ConsentManager.requestOptIn(['VIDEO'])).toBe(true);
  expect(await ConsentManager.isAllowed('VIDEO')).toBe(true);
  expect(await ConsentManager.isAllowed('ARTICLE')).toBe(false);
});

test('stored record has version, types, a valid givenAt, no revokedAt, and is not synced', async () => {
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  const stored = await ExtensionStorage.getConsent();
  expect(stored?.record.consentVersion).toBe(CONSENT_VERSION);
  expect(stored?.record.allowedTypes).toEqual(['VIDEO', 'ARTICLE']);
  expect(Number.isNaN(Date.parse(stored!.record.givenAt))).toBe(false);
  expect(stored?.record.revokedAt ?? null).toBeNull();
  expect(stored?.synced).toBe(false);
});

test('agreeing does not turn tracking on', async () => {
  await ConsentManager.requestOptIn(['VIDEO']);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
});

test('revoke() makes every type disallowed', async () => {
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  await ConsentManager.revoke();
  expect(await ConsentManager.isAllowed('VIDEO')).toBe(false);
  expect(await ConsentManager.isAllowed('ARTICLE')).toBe(false);
  expect((await ExtensionStorage.getConsent())?.record.revokedAt).toBeTruthy();
});

test('revoke() pauses tracking even if it was on', async () => {
  await ConsentManager.requestOptIn(['VIDEO']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await ConsentManager.revoke();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
});

test('revoke() empties the pending queue', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.savePending(item);
  await ExtensionStorage.savePending(item);
  await ConsentManager.revoke();
  expect(await ExtensionStorage.loadPending()).toEqual([]);
});

test('after revoke() a new requestOptIn gives a new record', async () => {
  await ConsentManager.requestOptIn(['VIDEO']);
  await ConsentManager.revoke();
  expect(await ConsentManager.requestOptIn(['ARTICLE'])).toBe(true);
  const stored = await ExtensionStorage.getConsent();
  expect(stored?.record.revokedAt ?? null).toBeNull();
  expect(stored?.record.allowedTypes).toEqual(['ARTICLE']);
  expect(await ConsentManager.isAllowed('ARTICLE')).toBe(true);
});

test('a consent with a different version counts as missing', async () => {
  await ExtensionStorage.setConsent({
    record: { consentVersion: 'old-version', allowedTypes: ['VIDEO'], givenAt: new Date().toISOString() },
    synced: true,
  });
  expect(await ConsentManager.hasActiveConsent()).toBe(false);
  expect(await ConsentManager.isAllowed('VIDEO')).toBe(false);
});

test('withdrawing for one account never touches another account that became active meanwhile', async () => {
  await signInAs(ALICE);
  await ConsentManager.requestOptIn(['ARTICLE']);
  await signInAs(BOB);
  await ExtensionStorage.savePending(capture(1));
  await signInAs(ALICE);
  const withdrawal = ConsentManager.revoke();
  await signInAs(BOB);
  await withdrawal.catch(() => {});
  expect(await ExtensionStorage.loadPending()).toHaveLength(1);
});
