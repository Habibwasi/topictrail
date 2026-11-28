import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, capture, signInAs } from '../test/helpers';
import { ExtensionStorage, NotSignedInError } from './extensionStorage';
import { CONSENT_VERSION } from './consentVersion';
import { decideCapture } from './captureRules';
import type { UserSettings } from './types';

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

// ---- Privacy settings (BAC-48 R-11 to R-14, R-18 to R-21, R-31) ----

const at = (url: string, n = 0) => ({ ...capture(n), sourceUrl: url });
const alice = () => ExtensionStorage.forAccount(ALICE.uid);
const serverSettings = (over: Partial<UserSettings> = {}): UserSettings => ({
  engagementThreshold: 0.1,
  continuationTimeSec: 5,
  excludedSites: [],
  trackingPaused: true,
  archiveGeneration: 0,
  ...over,
});
const urls = async () => (await ExtensionStorage.loadPending()).map((i) => i.sourceUrl);

test('R-11: excluding a site deletes its queued and failed items, only those, and bumps the epoch', async () => {
  await ExtensionStorage.savePending(at('https://bank.com/a', 1));
  await ExtensionStorage.savePending(at('https://login.bank.com/b', 2));
  await ExtensionStorage.savePending(at('https://other.com/c', 3));
  await ExtensionStorage.savePending(at('https://notbank.com/d', 4));
  await ExtensionStorage.savePending(at('https://bank.com.evil.test/e', 5));
  const failed = await ExtensionStorage.savePending(at('https://bank.com/f', 6));
  const failedOther = await ExtensionStorage.savePending(at('https://other.com/g', 7));
  await alice().moveToFailed([failed.clientItemId, failedOther.clientItemId]);
  const epoch = await alice().getEpoch();

  expect(await alice().excludeSite('bank.com')).toBe(3);

  expect(await urls()).toEqual(['https://other.com/c', 'https://notbank.com/d', 'https://bank.com.evil.test/e']);
  expect((await ExtensionStorage.loadFailed()).map((f) => f.item.sourceUrl)).toEqual(['https://other.com/g']);
  expect(await alice().getEpoch()).toBe(epoch + 1);
  expect((await alice().getSettings()).excludedSites).toEqual(['bank.com']);
  expect((await alice().getSyncState()).siteChanges).toEqual([{ op: 'add', host: 'bank.com' }]);
});

test('R-11: the purge touches only the excluded site, not items refused for other reasons', async () => {
  await ExtensionStorage.savePending(at('https://other.com/login', 1));
  await ExtensionStorage.savePending(at('https://bank.com/a', 2));
  expect(await alice().excludeSite('bank.com')).toBe(1);
  expect(await urls()).toEqual(['https://other.com/login']);
});

test("R-31: excluding a site for one account never touches another account's data", async () => {
  await signInAs(BOB);
  await ExtensionStorage.savePending(at('https://bank.com/bob', 1));
  await signInAs(ALICE);
  await ExtensionStorage.savePending(at('https://bank.com/alice', 2));
  await alice().excludeSite('bank.com');
  expect(await urls()).toEqual([]);
  await signInAs(BOB);
  expect(await urls()).toEqual(['https://bank.com/bob']);
  expect((await ExtensionStorage.getSettings()).excludedSites).toEqual([]);
  expect((await ExtensionStorage.getSyncState()).siteChanges).toEqual([]);
});

test('R-11: after excludeSite an old-epoch save is refused and a fresh one sees the list', async () => {
  const epoch = await alice().getEpoch();
  await alice().excludeSite('bank.com');
  const build = vi.fn(() => at('https://bank.com/x'));
  expect(await alice().savePendingIf(epoch, build)).toBeNull();
  expect(build).not.toHaveBeenCalled();
  let seen: string[] = [];
  await alice().savePendingIf(await alice().getEpoch(), ({ settings }) => {
    seen = settings.excludedSites;
    return null;
  });
  expect(seen).toEqual(['bank.com']);
});

test('excludeSite refuses a value that is not a bare host and changes nothing', async () => {
  const epoch = await alice().getEpoch();
  await expect(alice().excludeSite('user@bank.com')).rejects.toThrow();
  await expect(alice().includeSite('')).rejects.toThrow();
  expect(await alice().getEpoch()).toBe(epoch);
  expect((await alice().getSyncState()).siteChanges).toEqual([]);
});

test('R-14: includeSite deletes nothing, bumps the epoch and records a remove', async () => {
  await alice().applyServerSettings(serverSettings({ excludedSites: ['mail.google.com', 'bank.com'] }));
  await ExtensionStorage.savePending(at('https://other.com/a', 1));
  const epoch = await alice().getEpoch();
  await alice().includeSite('bank.com');
  expect((await alice().getSettings()).excludedSites).toEqual(['mail.google.com']);
  expect(await urls()).toEqual(['https://other.com/a']);
  expect(await alice().getEpoch()).toBe(epoch + 1);
  expect((await alice().getSyncState()).siteChanges).toEqual([{ op: 'remove', host: 'bank.com' }]);
});

test('R-20: an offline change survives a settings fetch', async () => {
  await alice().excludeSite('bank.com');
  await alice().includeSite('mail.google.com');
  const s = await alice().applyServerSettings(serverSettings({ excludedSites: ['mail.google.com', 'x.com'] }));
  expect(s.excludedSites).toEqual(['x.com', 'bank.com']);
  expect((await alice().getSyncState()).siteChanges).toHaveLength(2);
});

test('R-13: an exclusion from the server deletes the matching queue, the failed list and bumps the epoch', async () => {
  await ExtensionStorage.savePending(at('https://x.com/a', 1));
  const f = await ExtensionStorage.savePending(at('https://www.x.com/b', 2));
  await ExtensionStorage.savePending(at('https://other.com/c', 3));
  await alice().moveToFailed([f.clientItemId]);
  const epoch = await alice().getEpoch();
  await alice().applyServerSettings(serverSettings({ excludedSites: ['x.com'] }));
  expect(await urls()).toEqual(['https://other.com/c']);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
  expect(await alice().getEpoch()).toBe(epoch + 1);
});

test('R-18, R-20: a saved rule is kept over the server values until it is pushed', async () => {
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  expect((await alice().getSyncState()).ruleDirty).toBe(true);
  let s = await alice().applyServerSettings(serverSettings({ engagementThreshold: 0.2, continuationTimeSec: 9 }));
  expect([s.engagementThreshold, s.continuationTimeSec]).toEqual([0.5, 30]);
  await alice().markRulePushed({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  expect((await alice().getSyncState()).ruleDirty).toBe(false);
  s = await alice().applyServerSettings(serverSettings({ engagementThreshold: 0.2, continuationTimeSec: 9 }));
  expect([s.engagementThreshold, s.continuationTimeSec]).toEqual([0.2, 9]);
});

test('markRulePushed keeps the flag when the rule changed again while it was sent', async () => {
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  await alice().saveRule({ engagementThreshold: 0.6, continuationTimeSec: 30 });
  await alice().markRulePushed({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  expect((await alice().getSyncState()).ruleDirty).toBe(true);
});

test.each([
  [0.05, 30],
  [1.05, 30],
  [0.5, 4],
  [0.5, 121],
  [0.5, 10.5],
  [Number.NaN, 30],
])('saveRule(%s, %s) is outside the allowed range: refused, nothing stored', async (threshold, seconds) => {
  await expect(alice().saveRule({ engagementThreshold: threshold, continuationTimeSec: seconds })).rejects.toThrow(RangeError);
  expect((await alice().getSyncState()).ruleDirty).toBe(false);
  expect((await alice().getSettings()).engagementThreshold).toBe(0.1);
});

test('R-19: markSitesPushed clears exactly the changes that were sent', async () => {
  await alice().excludeSite('a.com');
  await alice().excludeSite('b.com');
  const sent = (await alice().getSyncState()).siteChanges;
  await alice().excludeSite('c.com'); // made while the request was on its way
  await alice().markSitesPushed(sent);
  expect((await alice().getSyncState()).siteChanges).toEqual([{ op: 'add', host: 'c.com' }]);
});

test('R-21: refused changes stay in effect, are not sent again, and a new change for the host clears the refusal', async () => {
  await alice().excludeSite('bank.com');
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  const sentSites = (await alice().getSyncState()).siteChanges;
  await alice().rejectSiteChanges(sentSites);
  await alice().rejectRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  let state = await alice().getSyncState();
  expect(state.siteChanges).toEqual([]);
  expect(state.rejectedSiteChanges).toEqual([{ op: 'add', host: 'bank.com' }]);
  expect([state.ruleDirty, state.ruleRejected]).toEqual([true, true]);
  // A fetch neither drops the exclusion nor the rule.
  const s = await alice().applyServerSettings(serverSettings());
  expect(s.excludedSites).toEqual(['bank.com']);
  expect(s.engagementThreshold).toBe(0.5);
  // Saving the rule again, or changing the host, asks for a new push.
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 31 });
  await alice().includeSite('bank.com');
  state = await alice().getSyncState();
  expect(state.ruleRejected).toBe(false);
  expect(state.rejectedSiteChanges).toEqual([]);
  expect(state.siteChanges).toEqual([{ op: 'remove', host: 'bank.com' }]);
  expect((await alice().getSettings()).excludedSites).toEqual([]);
});

test('R-31: withdrawing consent keeps unsaved exclusions and the unsaved rule, and they still apply', async () => {
  await ExtensionStorage.giveConsent({
    record: { consentVersion: CONSENT_VERSION, allowedTypes: ['VIDEO'], givenAt: new Date().toISOString(), revokedAt: null },
    synced: true,
  });
  await alice().excludeSite('bank.com');
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  await ExtensionStorage.withdrawConsent();
  let state = await alice().getSyncState();
  expect(state.siteChanges).toEqual([{ op: 'add', host: 'bank.com' }]);
  expect(state.ruleDirty).toBe(true);
  expect((await alice().getSettings()).excludedSites).toEqual(['bank.com']);

  const consent = (await alice().getConsent())!;
  await alice().setConsent({ ...consent, record: { ...consent.record, revokedAt: null }, synced: true });
  expect(await alice().withdrawnElsewhere((await alice().getConsent())!)).toBe(true);
  state = await alice().getSyncState();
  expect(state.siteChanges).toEqual([{ op: 'add', host: 'bank.com' }]);
  expect(state.ruleDirty).toBe(true);
});

test('R-3, R-31: a writer for account A after a switch to B throws and changes neither account', async () => {
  const a = alice();
  await signInAs(BOB);
  await ExtensionStorage.savePending(at('https://bank.com/bob', 1));
  await expect(a.excludeSite('bank.com')).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.includeSite('bank.com')).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 })).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.applyServerSettings(serverSettings({ excludedSites: ['bank.com'] }))).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.markSitesPushed([])).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.markRulePushed({ engagementThreshold: 0.5, continuationTimeSec: 30 })).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.dropExcluded()).rejects.toBeInstanceOf(NotSignedInError);
  await expect(a.setReminderInterval(1)).rejects.toBeInstanceOf(NotSignedInError);
  expect(await urls()).toEqual(['https://bank.com/bob']);
  expect((await ExtensionStorage.getSettings()).excludedSites).toEqual([]);
  expect(await a.getSyncState()).toMatchObject({ siteChanges: [], ruleDirty: false });
  expect(await a.getSettings()).toMatchObject({ excludedSites: [] });
});

test('R-12: dropExcluded deletes queued items the current list refuses and returns the rest', async () => {
  await ExtensionStorage.savePending(at('https://bank.com/a', 1));
  await ExtensionStorage.savePending(at('https://other.com/b', 2));
  await ExtensionStorage.updateSettings({ excludedSites: ['bank.com'] }); // list changed without the purge
  const rest = await alice().dropExcluded();
  expect(rest.map((i) => i.sourceUrl)).toEqual(['https://other.com/b']);
  expect(await urls()).toEqual(['https://other.com/b']);
});

test('R-5: pausing works with no network: paused at once, epoch raised, capture refused', async () => {
  const spy = vi.spyOn(globalThis, 'fetch');
  await ExtensionStorage.giveConsent({
    record: { consentVersion: CONSENT_VERSION, allowedTypes: ['VIDEO'], givenAt: new Date().toISOString(), revokedAt: null },
    synced: true,
  });
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  expect((await decideCapture('https://www.youtube.com/watch?v=abcdefghijk', 'VIDEO')).allowed).toBe(true);
  const epoch = await alice().getEpoch();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(await alice().getEpoch()).toBe(epoch + 1);
  expect(await decideCapture('https://www.youtube.com/watch?v=abcdefghijk', 'VIDEO')).toEqual({ allowed: false, reason: 'TRACKING_PAUSED' });
  expect(spy).not.toHaveBeenCalled();
});

test('R-31: deleteAccountData removes the reminder key; watchActive fires on a reminder change', async () => {
  await alice().setReminderInterval(30);
  expect(await alice().getReminder()).toMatchObject({ intervalDays: 30 });
  const cb = vi.fn();
  const stop = ExtensionStorage.watchActive(cb);
  await new Promise((r) => setTimeout(r, 0));
  cb.mockClear();
  await alice().setReminderInterval(1);
  await vi.waitFor(() => expect(cb).toHaveBeenCalled());
  stop();
  await ExtensionStorage.setActiveAccount(null);
  await ExtensionStorage.deleteAccountData(ALICE.uid);
  await signInAs(ALICE);
  expect(await alice().getReminder()).toEqual({ intervalDays: 7, nextDueAt: null });
});

const DAY_MS = 86_400_000;

test('R-24, R-26: resuming sets the next reminder, pausing clears it, an interval change restarts the count', async () => {
  expect(await alice().getReminder()).toEqual({ intervalDays: 7, nextDueAt: null });
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 1000);
  expect(await alice().getReminder()).toEqual({ intervalDays: 7, nextDueAt: 1000 + 7 * DAY_MS });
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 5000); // already on: not reset
  expect((await alice().getReminder()).nextDueAt).toBe(1000 + 7 * DAY_MS);
  await alice().setReminderInterval(1, 2 * DAY_MS);
  expect(await alice().getReminder()).toEqual({ intervalDays: 1, nextDueAt: 3 * DAY_MS });
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  expect((await alice().getReminder()).nextDueAt).toBeNull();
  await alice().setReminderInterval(30, 9 * DAY_MS); // paused: stays off
  expect((await alice().getReminder()).nextDueAt).toBeNull();
});

test('R-25: markReminderShown succeeds once per due time and moves the next one an interval on', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  expect(await alice().markReminderShown(6 * DAY_MS)).toBe(false); // not due yet
  expect(await alice().markReminderShown(21 * DAY_MS)).toBe(true); // three periods missed: one notice
  expect(await alice().markReminderShown(21 * DAY_MS)).toBe(false);
  expect((await alice().getReminder()).nextDueAt).toBe(28 * DAY_MS);
});

test('R-24: tracking already on with no reminder stored (an update) starts the count at the first check', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await fakeBrowser.storage.local.remove(`acct:${ALICE.uid}:reminder`); // as an older version, with no reminder stored
  expect(await alice().getReminder()).toEqual({ intervalDays: 7, nextDueAt: null });
  expect(await alice().markReminderShown(DAY_MS)).toBe(false);
  expect((await alice().getReminder()).nextDueAt).toBe(8 * DAY_MS);
  expect(await alice().markReminderShown(8 * DAY_MS)).toBe(true);
});

test('R-24: changing the interval while tracking is on always sets a due time', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false }, 0);
  await fakeBrowser.storage.local.remove(`acct:${ALICE.uid}:reminder`); // as an older version, with no reminder stored
  await alice().setReminderInterval(1, 2 * DAY_MS);
  expect(await alice().getReminder()).toEqual({ intervalDays: 1, nextDueAt: 3 * DAY_MS });
});

test('a server-side pause or resume also starts and stops the reminder', async () => {
  await alice().applyServerSettings(serverSettings({ trackingPaused: false }));
  expect((await alice().getReminder()).nextDueAt).not.toBeNull();
  await alice().applyServerSettings(serverSettings({ trackingPaused: true }));
  expect((await alice().getReminder()).nextDueAt).toBeNull();
});
