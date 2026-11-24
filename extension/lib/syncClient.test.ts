import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { BASE_URL, createMockApi, type MockApi } from '../test/mockApi';
import { schemaErrors } from '../test/openapi';
import { ALICE, BOB, capture, signInAs } from '../test/helpers';
import { SessionEnded } from './auth';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';
import { createSyncClient } from './syncClient';
import type { CaptureFields } from './types';
import type { ServerUserSettings } from './apiTypes';

const TOKEN = 'token-alice';
let api: MockApi;
let consoleSpies: Array<ReturnType<typeof vi.spyOn>>;

function client(opts: { getIdToken?: (force: boolean) => Promise<string>; uid?: string } = {}) {
  return createSyncClient({
    baseUrl: BASE_URL,
    fetch: api.fetch,
    getIdToken: opts.getIdToken ?? (async () => TOKEN),
    store: ExtensionStorage.forAccount(opts.uid ?? ALICE.uid),
  });
}

/** Alice signed in, consented to everything, tracking on, server already in step. */
async function readyToUpload() {
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await client().syncAll(); // consent + settings push
  api.log.length = 0;
}

async function queue(n: number, make: (i: number) => CaptureFields = capture) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push((await ExtensionStorage.savePending(make(i))).clientItemId);
  return ids;
}

const uploads = () => api.requests('POST', '/v1/sync/items');
const sentIds = (i: number) => (uploads()[i]!.body as { items: Array<{ clientItemId: string }> }).items.map((x) => x.clientItemId);
const queuedIds = async () => (await ExtensionStorage.loadPending()).map((i) => i.clientItemId);

beforeEach(async () => {
  fakeBrowser.reset();
  api = createMockApi();
  api.tokens.set(TOKEN, ALICE.uid);
  await signInAs(ALICE);
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
});

afterEach(() => {
  // R-3, R-11: nothing the client does may reach the console.
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

// ---- Requests (R-9 to R-11) ----

test('every request carries the bearer token and never a userId', async () => {
  await readyToUpload();
  await queue(2);
  await client().syncAll();
  expect(api.log.length).toBeGreaterThan(0);
  for (const r of api.log) {
    expect(r.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.stringify(r.body ?? {})).not.toMatch(/userId/i);
    expect(r.path).not.toContain(ALICE.uid);
  }
});

test('a 401 forces one token refresh and one retry', async () => {
  await readyToUpload();
  await queue(1);
  const getIdToken = vi.fn(async (force: boolean) => (force ? 'token-fresh' : 'token-old'));
  api.tokens.set('token-fresh', ALICE.uid);
  await client({ getIdToken }).uploadPending();
  expect(getIdToken.mock.calls).toEqual([[false], [true]]);
  expect(await queuedIds()).toEqual([]);
});

test('a second 401 is "session expired" and keeps the queue', async () => {
  await readyToUpload();
  await queue(2);
  const getIdToken = vi.fn(async () => 'token-unknown');
  await expect(client({ getIdToken }).uploadPending()).rejects.toMatchObject({ syncCode: 'SESSION_EXPIRED' });
  expect(getIdToken).toHaveBeenCalledTimes(2);
  expect(uploads()).toHaveLength(2);
  expect(await queuedIds()).toHaveLength(2);
});

test('an ended session is "session expired" without any request', async () => {
  await queue(1);
  const getIdToken = async () => {
    throw new SessionEnded();
  };
  await expect(client({ getIdToken }).syncAll()).rejects.toMatchObject({ syncCode: 'SESSION_EXPIRED' });
  expect(api.log).toHaveLength(0);
});

test('a token refresh that fails offline is a network error, not a sign-out', async () => {
  await queue(1);
  const getIdToken = async () => {
    throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' });
  };
  await expect(client({ getIdToken }).syncAll()).rejects.toMatchObject({ syncCode: 'NETWORK' });
});

test('branching uses the problem code, not the status or the title', async () => {
  await readyToUpload();
  await queue(1);
  // A 400 whose code says CONSENT_REQUIRED is treated as CONSENT_REQUIRED.
  api.failNext({ status: 400, code: 'CONSENT_REQUIRED' });
  await expect(client().uploadPending()).rejects.toMatchObject({ syncCode: 'CONSENT_REQUIRED' });
  // Without a problem body the status decides.
  api.failNext({ status: 502, plain: true });
  await expect(client().uploadPending()).rejects.toMatchObject({ syncCode: 'SERVER' });
});

// ---- Upload (R-12, R-13) ----

test('250 queued items go out as 100, 100, 50, oldest first, and the queue ends empty', async () => {
  await readyToUpload();
  const ids = await queue(250);
  const result = await client().uploadPending();
  expect(uploads().map((_, i) => sentIds(i).length)).toEqual([100, 100, 50]);
  expect([...sentIds(0), ...sentIds(1), ...sentIds(2)]).toEqual(ids);
  expect(result).toEqual({ accepted: 250, rejected: 0, failed: 0 });
  expect(await queuedIds()).toEqual([]);
});

test('items are sent exactly as stored', async () => {
  await readyToUpload();
  await queue(1);
  const [stored] = await ExtensionStorage.loadPending();
  await client().uploadPending();
  expect((uploads()[0]!.body as { items: unknown[] }).items[0]).toEqual(stored);
});

test('only the given account\'s items are sent', async () => {
  await readyToUpload();
  await signInAs(BOB);
  await ExtensionStorage.savePending(capture(99));
  await signInAs(ALICE);
  await queue(1);
  await client().uploadPending();
  expect(sentIds(0)).toHaveLength(1);
  expect(await ExtensionStorage.waitingCountFor(BOB.uid)).toBe(1);
});

test('accepted and rejected ids are removed; items added meanwhile stay', async () => {
  await readyToUpload();
  await queue(1, (i) => ({ ...capture(i), contentType: 'VIDEO', platform: 'YOUTUBE', platformItemId: 'abc' }));
  api.user(ALICE.uid).consent!.allowedTypes = ['ARTICLE']; // the server will reject the video
  await queue(1);
  const realFetch = api.fetch;
  let late = '';
  api.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    if (!late) late = (await ExtensionStorage.savePending(capture(50))).clientItemId;
    return res;
  };
  const result = await client().uploadPending();
  expect(result).toEqual({ accepted: 1, rejected: 1, failed: 0 });
  expect(await queuedIds()).toEqual([late]);
});

test('sending the same items again reports them accepted again', async () => {
  await readyToUpload();
  const ids = await queue(3);
  await client().uploadPending();
  for (const id of ids) await ExtensionStorage.savePending({ ...capture(0), clientItemId: id });
  const result = await client().uploadPending();
  expect(result.accepted).toBe(3);
  expect(api.user(ALICE.uid).items.size).toBe(3);
  expect(await queuedIds()).toEqual([]);
});

test('a newer archiveGeneration in the response fetches settings again', async () => {
  await readyToUpload();
  await queue(1);
  api.user(ALICE.uid).settings.archiveGeneration = 4;
  await client().uploadPending();
  expect(api.requests('GET', '/v1/settings')).toHaveLength(1);
  expect((await ExtensionStorage.getSettings()).archiveGeneration).toBe(4);
});

// ---- Errors that keep the queue (R-14) ----

test.each([
  ['403 CONSENT_REQUIRED', { status: 403, code: 'CONSENT_REQUIRED' }, 'CONSENT_REQUIRED'],
  ['409 TRACKING_PAUSED', { status: 409, code: 'TRACKING_PAUSED' }, 'TRACKING_PAUSED'],
  ['429 RATE_LIMITED', { status: 429, code: 'RATE_LIMITED', headers: { 'Retry-After': '120' } }, 'RATE_LIMITED'],
  ['500 INTERNAL', { status: 500, code: 'INTERNAL' }, 'SERVER'],
  ['503 UNAVAILABLE', { status: 503, code: 'UNAVAILABLE' }, 'SERVER'],
  ['a network error', 'network', 'NETWORK'],
] as const)('%s leaves the queue unchanged', async (_name, failure, syncCode) => {
  await readyToUpload();
  const ids = await queue(3);
  api.failNext(failure as Parameters<MockApi['failNext']>[0]);
  await expect(client().uploadPending()).rejects.toMatchObject({ syncCode });
  expect(await queuedIds()).toEqual(ids);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
});

test('429 passes Retry-After on', async () => {
  await readyToUpload();
  await queue(1);
  api.failNext({ status: 429, code: 'RATE_LIMITED', headers: { 'Retry-After': '120' } });
  await expect(client().uploadPending()).rejects.toMatchObject({ retryAfterSec: 120 });
});

test('CONSENT_REQUIRED on upload checks consent and never re-sends it (BAC-59 R-23)', async () => {
  await readyToUpload();
  await queue(1);
  api.user(ALICE.uid).consent = null;
  await expect(client().uploadPending()).rejects.toMatchObject({ syncCode: 'CONSENT_REQUIRED' });
  expect(api.requests('GET', '/v1/consent')).toHaveLength(1);
  const consent = (await ExtensionStorage.getConsent())!;
  expect(consent.synced).toBe(true);
  expect(consent.record.revokedAt).toBeTruthy();
  await client().syncAll();
  expect(api.requests('POST', '/v1/consent')).toHaveLength(0);
  expect(api.requests('DELETE', '/v1/consent')).toHaveLength(0);
  expect(api.user(ALICE.uid).consent).toBeNull();
});

test('CONSENT_REQUIRED while the server still has consent keeps the queue and the consent (BAC-59 R-23)', async () => {
  await readyToUpload();
  const ids = await queue(2);
  api.failNext({ status: 403, code: 'CONSENT_REQUIRED' }, 1, '/v1/sync/items');
  await expect(client().uploadPending()).rejects.toMatchObject({ syncCode: 'CONSENT_REQUIRED' });
  expect(api.requests('GET', '/v1/consent')).toHaveLength(1);
  expect(await queuedIds()).toEqual(ids);
  expect(await ExtensionStorage.getConsent()).toMatchObject({ synced: true, record: { revokedAt: null } });
});

// ---- 413 and 422 (R-15) ----

test('413 halves the batch until it fits', async () => {
  await readyToUpload();
  await queue(8);
  const oneItem = JSON.stringify({ items: [(await ExtensionStorage.loadPending())[0]] }).length;
  api.maxBodyBytes = oneItem * 2.5;
  const result = await client().uploadPending();
  expect(result.accepted).toBe(8);
  expect(uploads().filter((r) => (r.body as { items: unknown[] }).items.length === 2)).toHaveLength(4);
  expect(await queuedIds()).toEqual([]);
});

test('422 isolates the one invalid item among 5: it moves aside, the other 4 upload', async () => {
  await readyToUpload();
  const ids = await queue(5);
  api.invalidIds.add(ids[2]!);
  const result = await client().uploadPending();
  expect(result).toEqual({ accepted: 4, rejected: 0, failed: 1 });
  expect(await queuedIds()).toEqual([]);
  const failed = await ExtensionStorage.loadFailed();
  expect(failed.map((f) => f.item.clientItemId)).toEqual([ids[2]]);
  expect(api.user(ALICE.uid).items.has(ids[2]!)).toBe(false);
});

test('an item that breaks the spec is caught the same way', async () => {
  await readyToUpload();
  await queue(2);
  await ExtensionStorage.savePending({ ...capture(3), title: '' }); // minLength 1 in the spec
  const result = await client().uploadPending();
  expect(result).toEqual({ accepted: 2, rejected: 0, failed: 1 });
});

// ---- Consent (R-16) ----

test('unsynced consent is sent before the first upload, and only once', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await queue(1);
  await client().syncAll();
  const order = api.log.map((r) => `${r.method} ${r.path}`);
  expect(order.indexOf('POST /v1/consent')).toBeLessThan(order.indexOf('POST /v1/sync/items'));
  expect((await ExtensionStorage.getConsent())!.synced).toBe(true);
  await client().syncAll();
  expect(api.requests('POST', '/v1/consent')).toHaveLength(1);
});

test('upload waits until the consent was accepted', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await queue(1);
  api.failNext({ status: 503, code: 'UNAVAILABLE' }, 1, '/v1/consent');
  await expect(client().syncAll()).rejects.toMatchObject({ syncCode: 'SERVER' });
  expect(uploads()).toHaveLength(0);
  expect((await ExtensionStorage.getConsent())!.synced).toBe(false);
});

test('revoked, unsynced consent is sent with DELETE /v1/consent and nothing is uploaded', async () => {
  await readyToUpload();
  await ConsentManager.revoke();
  await client().syncAll();
  expect(api.requests('DELETE', '/v1/consent')).toHaveLength(1);
  expect(api.user(ALICE.uid).consent).toBeNull();
  expect((await ExtensionStorage.getConsent())!.synced).toBe(true);
  expect((await ExtensionStorage.getSettings()).archiveGeneration).toBe(1);
  expect(uploads()).toHaveLength(0);
});

test('no consent at all: nothing is uploaded', async () => {
  await queue(1);
  await client().syncAll();
  expect(uploads()).toHaveLength(0);
  expect(api.requests('POST', '/v1/consent')).toHaveLength(0);
});

// ---- Settings (R-17, R-18) ----

test('turning tracking on pushes PATCH /v1/settings; then uploads work', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await queue(1);
  await client().syncAll();
  const patches = api.requests('PATCH', '/v1/settings');
  expect(patches.map((r) => r.body)).toEqual([{ trackingPaused: false }]);
  expect((await ExtensionStorage.getSyncState()).settingsDirty).toBe(false);
  expect(await queuedIds()).toEqual([]);
});

test('a failed push keeps the flag and is retried on the next sync', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  api.failNext('network', 1, '/v1/settings');
  await expect(client().syncAll()).rejects.toMatchObject({ syncCode: 'NETWORK' });
  expect((await ExtensionStorage.getSyncState()).settingsDirty).toBe(true);
  await client().syncAll();
  // The first attempt failed at the GET that comes before the push (BAC-59 R-24).
  expect(api.requests('PATCH', '/v1/settings')).toHaveLength(1);
  expect(api.user(ALICE.uid).settings.trackingPaused).toBe(false);
});

test('fetch keeps the local pause choice while a push is pending, and takes the server\'s otherwise', async () => {
  const store = ExtensionStorage.forAccount(ALICE.uid);
  await ExtensionStorage.updateSettings({ trackingPaused: false }); // not pushed
  await client().fetchSettings();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
  await store.markSettingsPushed({ trackingPaused: false });
  await client().fetchSettings(); // server still says paused
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
});

test('fetch updates threshold, continuation time, excluded sites and generation', async () => {
  Object.assign(api.user(ALICE.uid).settings, {
    engagementThreshold: 0.25,
    continuationTimeSec: 9,
    excludedSites: ['bank.dk'],
    archiveGeneration: 3,
  });
  const s = await client().fetchSettings();
  expect(s).toMatchObject({ engagementThreshold: 0.25, continuationTimeSec: 9, excludedSites: ['bank.dk'], archiveGeneration: 3 });
  expect(await ExtensionStorage.getSettings()).toEqual(s);
});

test('paused tracking: settings are fetched but nothing is uploaded', async () => {
  await readyToUpload();
  await queue(1);
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await client().syncAll();
  expect(uploads()).toHaveLength(0);
  expect(await queuedIds()).toHaveLength(1);
});

// ---- The bodies match the spec (R-25) ----

test('upload, consent and settings bodies validate against openapi.yaml', async () => {
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await queue(3);
  await ExtensionStorage.savePending({
    ...capture(9),
    platform: 'YOUTUBE',
    platformItemId: 'dQw4w9WgXcQ',
    contentType: 'VIDEO',
    description: 'A video',
    events: [
      {
        occurredAt: '2026-10-30T14:05:00Z',
        metric: 'WATCH_RATIO',
        observedValue: 0.25,
        thresholdValue: 0.1,
        ruleVersion: 'watch-ratio-v1',
        watchedSeconds: 150,
        videoDurationSeconds: 600,
      },
    ],
  });
  await client().syncAll();
  const schemaFor = { '/v1/sync/items': 'UploadRequest', '/v1/consent': 'ConsentInput', '/v1/settings': 'UserSettingsUpdate' } as const;
  const sent = api.log.filter((r) => r.body !== undefined);
  expect(new Set(sent.map((r) => r.path))).toEqual(new Set(Object.keys(schemaFor)));
  for (const r of sent) expect(schemaErrors(schemaFor[r.path as keyof typeof schemaFor], r.body)).toBeNull();
  expect(api.user(ALICE.uid).items.size).toBe(4);
});

test('withdrawing consent during a batch stops the remaining batches', async () => {
  await readyToUpload();
  await queue(150);
  const realFetch = api.fetch;
  api.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    if (String(input).endsWith('/v1/sync/items')) await ConsentManager.revoke();
    return res;
  };
  await client().uploadPending();
  expect(uploads()).toHaveLength(1);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
});

// ---- Changes made in the dashboard (BAC-59 R-22 to R-24) ----

/** A change made elsewhere (the dashboard): the server's settings change and get a new `updatedAt`. */
function changeOnServer(change: Partial<ServerUserSettings>, at = '2026-12-01T00:00:00Z') {
  const u = api.user(ALICE.uid);
  u.settings = { ...u.settings, ...change, updatedAt: at };
}

function withdrawInDashboard() {
  const u = api.user(ALICE.uid);
  u.consent = null;
  changeOnServer({ trackingPaused: true, archiveGeneration: u.settings.archiveGeneration + 1 });
}

test('R-22: a withdrawal made in the dashboard is applied locally without sending anything', async () => {
  await readyToUpload();
  await queue(3);
  await ExtensionStorage.forAccount(ALICE.uid).moveToFailed([(await queuedIds())[0]!]);
  withdrawInDashboard();
  expect(await client().syncAll()).toBeNull();
  const consent = (await ExtensionStorage.getConsent())!;
  expect(consent).toMatchObject({ synced: true });
  expect(consent.record.revokedAt).toBeTruthy();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect((await ExtensionStorage.getSyncState()).settingsDirty).toBe(false);
  expect(await queuedIds()).toEqual([]);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
  expect(api.requests('POST', '/v1/consent')).toHaveLength(0);
  expect(api.requests('DELETE', '/v1/consent')).toHaveLength(0);
  expect(uploads()).toHaveLength(0);
  // Later syncs send no consent either.
  await client().syncAll();
  expect(api.requests('POST', '/v1/consent')).toHaveLength(0);
});

test('R-22: with an active consent on the server nothing changes and the upload runs', async () => {
  await readyToUpload();
  await queue(2);
  await client().syncAll();
  expect(api.requests('GET', '/v1/consent')).toHaveLength(1);
  expect(await queuedIds()).toEqual([]);
  expect((await ExtensionStorage.getConsent())!.record.revokedAt).toBeNull();
});

test('R-22: the check changes only the account it was made for', async () => {
  await readyToUpload();
  await queue(1);
  withdrawInDashboard();
  const fetchThenSwitch: typeof fetch = async (input, init) => {
    const res = await api.fetch(input, init);
    if (String(input).endsWith('/v1/consent')) await signInAs(BOB);
    return res;
  };
  const c = createSyncClient({ baseUrl: BASE_URL, fetch: fetchThenSwitch, getIdToken: async () => TOKEN, store: ExtensionStorage.forAccount(ALICE.uid) });
  await expect(c.syncAll()).rejects.toThrow();
  expect(await ExtensionStorage.forAccount(BOB.uid).getConsent()).toBeNull();
  expect(await ExtensionStorage.forAccount(ALICE.uid).loadPending()).toHaveLength(1);
});

test('R-23: PATCH /v1/settings answered CONSENT_REQUIRED checks consent instead of re-sending it', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await client().syncAll();
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  api.log.length = 0;
  // Consent is withdrawn elsewhere just as the resume is pushed.
  const patchRefused: typeof fetch = async (input, init) => {
    if (init?.method !== 'PATCH') return api.fetch(input, init);
    api.user(ALICE.uid).consent = null;
    return new Response(JSON.stringify({ type: 'about:blank', title: 'x', status: 403, code: 'CONSENT_REQUIRED' }), {
      status: 403,
      headers: { 'Content-Type': 'application/problem+json' },
    });
  };
  const c = createSyncClient({ baseUrl: BASE_URL, fetch: patchRefused, getIdToken: async () => TOKEN, store: ExtensionStorage.forAccount(ALICE.uid) });
  await expect(c.syncAll()).rejects.toMatchObject({ syncCode: 'CONSENT_REQUIRED' });
  expect(api.requests('GET', '/v1/consent')).toHaveLength(2); // start of sync, then after the 403
  const consent = (await ExtensionStorage.getConsent())!;
  expect(consent.synced).toBe(true);
  expect(consent.record.revokedAt).toBeTruthy();
  await client().syncAll();
  expect(api.requests('POST', '/v1/consent')).toHaveLength(0);
});

test('R-23: a consent given on this device and not synced yet is sent once, as before', async () => {
  await ConsentManager.requestOptIn(['ARTICLE']);
  await client().syncAll();
  await client().syncAll();
  expect(api.requests('POST', '/v1/consent')).toHaveLength(1);
});

test('R-24: an unpushed pause is pushed and the notice set when the server changed since', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true }); // offline pause
  changeOnServer({ excludedSites: ['mail.google.com', 'example.org'] });
  await client().syncAll();
  expect(api.requests('PATCH', '/v1/settings').map((r) => r.body)).toEqual([{ trackingPaused: true }]);
  expect(api.user(ALICE.uid).settings).toMatchObject({ trackingPaused: true, excludedSites: ['mail.google.com', 'example.org'] });
  expect((await ExtensionStorage.getSyncState()).pauseOverrodeRemote).toBe(true);
  // Resuming (or pausing again) closes the notice.
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  expect((await ExtensionStorage.getSyncState()).pauseOverrodeRemote).toBe(false);
});

test('R-24: an unpushed pause with the server unchanged is pushed without the notice', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await client().syncAll();
  expect(api.requests('PATCH', '/v1/settings').map((r) => r.body)).toEqual([{ trackingPaused: true }]);
  expect((await ExtensionStorage.getSyncState()).pauseOverrodeRemote).toBe(false);
});

test('R-24: the notice can be closed', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  changeOnServer({ trackingPaused: false });
  await client().syncAll();
  expect((await ExtensionStorage.getSyncState()).pauseOverrodeRemote).toBe(true);
  await ExtensionStorage.dismissPauseNotice();
  expect((await ExtensionStorage.getSyncState()).pauseOverrodeRemote).toBe(false);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
});

test('R-24: an unpushed resume with the server unchanged is pushed', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await client().syncAll();
  api.log.length = 0;
  await ExtensionStorage.updateSettings({ trackingPaused: false }); // offline resume
  await client().syncAll();
  expect(api.requests('PATCH', '/v1/settings').map((r) => r.body)).toEqual([{ trackingPaused: false }]);
  expect(api.user(ALICE.uid).settings.trackingPaused).toBe(false);
});

test('R-24: an unpushed resume is dropped when the server changed since; the server value is kept', async () => {
  await readyToUpload();
  await ExtensionStorage.updateSettings({ trackingPaused: true });
  await client().syncAll();
  api.log.length = 0;
  await ExtensionStorage.updateSettings({ trackingPaused: false }); // offline resume
  // Meanwhile in the dashboard: resume, then pause again.
  changeOnServer({ trackingPaused: false }, '2026-12-01T00:00:00Z');
  changeOnServer({ trackingPaused: true }, '2026-12-01T00:01:00Z');
  await queue(1);
  expect(await client().syncAll()).toBeNull();
  expect(api.requests('PATCH', '/v1/settings')).toHaveLength(0);
  expect(uploads()).toHaveLength(0);
  expect((await ExtensionStorage.getSyncState()).settingsDirty).toBe(false);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(api.user(ALICE.uid).settings.trackingPaused).toBe(true);
});

test.each([-3_600_000, 3_600_000])('R-24: a device clock off by %i ms changes nothing', async (offset) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + offset);
  try {
    await readyToUpload();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    await client().syncAll();
    api.log.length = 0;
    await ExtensionStorage.updateSettings({ trackingPaused: false });
    changeOnServer({ trackingPaused: true });
    await client().syncAll();
    expect(api.requests('PATCH', '/v1/settings')).toHaveLength(0);
    expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
