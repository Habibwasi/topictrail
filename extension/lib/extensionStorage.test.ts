import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture, signInAs } from '../test/helpers';
import { ExtensionStorage, NotSignedInError } from './extensionStorage';
import { CONSENT_VERSION } from './consentVersion';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(async () => {
  fakeBrowser.reset();
  await signInAs(ALICE);
});

test('fresh storage returns the default settings', async () => {
  const s = await ExtensionStorage.getSettings();
  expect(s.trackingPaused).toBe(true);
  expect(s.archiveGeneration).toBe(0);
  expect(s.engagementThreshold).toBe(0.1);
  expect(s.excludedSites).toEqual([]);
  expect(s.continuationTimeSec).toBe(5);
});

test('updateSettings merges and keeps the other fields', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  const s = await ExtensionStorage.getSettings();
  expect(s.trackingPaused).toBe(false);
  expect(s.engagementThreshold).toBe(0.1);
});

test('savePending adds a UUID v4 id and the cached archiveGeneration', async () => {
  await ExtensionStorage.updateSettings({ archiveGeneration: 3 });
  const item = await ExtensionStorage.savePending(capture());
  expect(item.clientItemId).toMatch(UUID_V4);
  expect(item.archiveGeneration).toBe(3);
});

test('ids are unique and stable', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  expect(a.clientItemId).not.toBe(b.clientItemId);
  const loaded = await ExtensionStorage.loadPending();
  expect(loaded[0]!.clientItemId).toBe(a.clientItemId);
});

test('loadPending returns oldest first', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  const c = await ExtensionStorage.savePending(capture(3));
  const ids = (await ExtensionStorage.loadPending()).map((i) => i.clientItemId);
  expect(ids).toEqual([a.clientItemId, b.clientItemId, c.clientItemId]);
});

test('removeSent removes only the given ids and ignores unknown ones', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  await ExtensionStorage.removeSent([a.clientItemId, 'unknown']);
  expect((await ExtensionStorage.loadPending()).map((i) => i.clientItemId)).toEqual([b.clientItemId]);
  await ExtensionStorage.removeSent([]);
  expect(await ExtensionStorage.loadPending()).toHaveLength(1);
});

test('saving an already-queued clientItemId changes nothing', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.savePending({ ...capture(2), clientItemId: a.clientItemId });
  const queue = await ExtensionStorage.loadPending();
  expect(queue).toHaveLength(1);
  expect(queue[0]!.title).toBe('Page 1');
});

test('50 concurrent savePending calls all end up in the queue', async () => {
  await Promise.all(Array.from({ length: 50 }, (_, i) => ExtensionStorage.savePending(capture(i))));
  expect(await ExtensionStorage.loadPending()).toHaveLength(50);
});

test('concurrent savePending and removeSent lose nothing that should remain', async () => {
  const keep = await ExtensionStorage.savePending(capture(0));
  const drop = await ExtensionStorage.savePending(capture(1));
  await Promise.all([
    ExtensionStorage.removeSent([drop.clientItemId]),
    ...Array.from({ length: 10 }, (_, i) => ExtensionStorage.savePending(capture(i + 2))),
  ]);
  const ids = (await ExtensionStorage.loadPending()).map((i) => i.clientItemId);
  expect(ids).toHaveLength(11);
  expect(ids).toContain(keep.clientItemId);
  expect(ids).not.toContain(drop.clientItemId);
});

test('a saved item has the required UploadItem fields', async () => {
  const item = await ExtensionStorage.savePending(capture());
  for (const key of [
    'clientItemId',
    'archiveGeneration',
    'platform',
    'sourceUrl',
    'title',
    'contentType',
    'capturedAt',
    'events',
  ]) {
    expect(item).toHaveProperty(key);
  }
  expect(item.events.length).toBeGreaterThanOrEqual(1);
});

test('nothing calls fetch', async () => {
  const spy = vi.spyOn(globalThis, 'fetch');
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  const a = await ExtensionStorage.savePending(capture());
  await ExtensionStorage.removeSent([a.clientItemId]);
  await ExtensionStorage.clearPending();
  expect(spy).not.toHaveBeenCalled();
});

// ---- Accounts (BAC-32 R-6 to R-8) ----

test('items, consent and settings are separate per account', async () => {
  await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await ExtensionStorage.setConsent({
    record: { consentVersion: 'v', allowedTypes: ['VIDEO'], givenAt: new Date().toISOString() },
    synced: false,
  });
  await signInAs(BOB);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(await ExtensionStorage.getConsent()).toBeNull();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  await ExtensionStorage.savePending(capture(2));
  await signInAs(ALICE);
  expect((await ExtensionStorage.loadPending()).map((i) => i.title)).toEqual(['Page 1']);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
});

test('the failed-items list is separate per account', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.forAccount(ALICE.uid).moveToFailed([a.clientItemId]);
  await signInAs(BOB);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
});

test('withdrawing consent clears both the pending queue and the failed list', async () => {
  const consent = {
    record: { consentVersion: CONSENT_VERSION, allowedTypes: ['VIDEO' as const], givenAt: new Date().toISOString(), revokedAt: null },
    synced: true,
  };
  await ExtensionStorage.giveConsent(consent);
  const a = await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.savePending(capture(2));
  await ExtensionStorage.forAccount(ALICE.uid).moveToFailed([a.clientItemId]);
  await ExtensionStorage.withdrawConsent();
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
  expect((await ExtensionStorage.getConsent())!.record.revokedAt).toBeTruthy();
});

test("waitingCountFor counts another account's queue and failed list", async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.savePending(capture(2));
  await ExtensionStorage.forAccount(ALICE.uid).moveToFailed([a.clientItemId]);
  await signInAs(BOB);
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(2);
  expect(await ExtensionStorage.waitingCountFor(BOB.uid)).toBe(0);
});

test("deleteAccountData removes only that account's data", async () => {
  await ExtensionStorage.savePending(capture(1));
  await signInAs(BOB);
  await ExtensionStorage.savePending(capture(2));
  await ExtensionStorage.deleteAccountData(ALICE.uid);
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(0);
  expect(await ExtensionStorage.loadPending()).toHaveLength(1);
});

test('signed out: savePending refuses, settings read as paused, account data is kept', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.setActiveAccount(null);
  await expect(ExtensionStorage.savePending(capture(2))).rejects.toBeInstanceOf(NotSignedInError);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(1);
  expect((await ExtensionStorage.getLastAccount())?.uid).toBe(ALICE.uid);
});

test('BAC-26 data with no owner is never given to an account', async () => {
  await ExtensionStorage.setActiveAccount(null);
  await fakeBrowser.storage.local.clear();
  const legacy = {
    pendingItems: [{ ...capture(9), clientItemId: 'legacy-1', archiveGeneration: 0 }],
    settings: { trackingPaused: false },
    consent: { record: { consentVersion: 'v', allowedTypes: ['VIDEO'], givenAt: 'x' }, synced: false },
  };
  await fakeBrowser.storage.local.set(legacy);
  await signInAs(BOB);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(await ExtensionStorage.getConsent()).toBeNull();
  expect(await fakeBrowser.storage.local.get(['pendingItems', 'settings', 'consent'])).toEqual(legacy);
});

test('changing trackingPaused marks the settings push; server settings keep it while marked', async () => {
  const store = ExtensionStorage.forAccount(ALICE.uid);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  expect((await store.getSyncState()).settingsDirty).toBe(true);
  const server = { engagementThreshold: 0.3, continuationTimeSec: 7, excludedSites: ['bank.dk'], trackingPaused: true, archiveGeneration: 2 };
  let s = await store.applyServerSettings(server);
  expect(s).toEqual({ ...server, trackingPaused: false });
  await store.markSettingsPushed({ trackingPaused: false });
  s = await store.applyServerSettings(server);
  expect(s.trackingPaused).toBe(true);
});

test('markSettingsPushed keeps the flag if the value changed again meanwhile', async () => {
  const store = ExtensionStorage.forAccount(ALICE.uid);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await store.markSettingsPushed({ trackingPaused: false });
  expect((await store.getSyncState()).settingsDirty).toBe(true);
});

test("watchActive fires for the active account's changes and for account switches", async () => {
  const cb = vi.fn();
  const stop = ExtensionStorage.watchActive(cb);
  await new Promise((r) => setTimeout(r, 0));
  await ExtensionStorage.savePending(capture(1));
  await vi.waitFor(() => expect(cb).toHaveBeenCalled());
  cb.mockClear();
  await signInAs(BOB);
  await vi.waitFor(() => expect(cb).toHaveBeenCalled());
  cb.mockClear();
  await expect(ExtensionStorage.forAccount(ALICE.uid).savePending(capture(2))).rejects.toThrow(NotSignedInError);
  await new Promise((r) => setTimeout(r, 10));
  expect(cb).not.toHaveBeenCalled();
  stop();
});

test('a stale writer cannot recreate data of an account that is no longer active', async () => {
  const alice = ExtensionStorage.forAccount(ALICE.uid);
  const consent = { record: { consentVersion: CONSENT_VERSION, allowedTypes: ['ARTICLE' as const], givenAt: new Date().toISOString(), revokedAt: null }, synced: true };
  await ExtensionStorage.setConsent(consent);
  await ExtensionStorage.setActiveAccount(null);
  await ExtensionStorage.deleteAccountData(ALICE.uid);
  await signInAs(BOB);
  await expect(alice.setConsent({ ...consent, synced: false })).rejects.toThrow(NotSignedInError);
  await expect(alice.markConsentSynced(consent)).rejects.toThrow(NotSignedInError);
  await expect(alice.updateSyncState({ failures: 1 })).rejects.toThrow(NotSignedInError);
  expect(await alice.getConsent()).toBeNull();
  expect(await ExtensionStorage.waitingCountFor(ALICE.uid)).toBe(0);
});
