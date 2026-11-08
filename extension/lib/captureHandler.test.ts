import { beforeEach, describe, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, signInAs } from '../test/helpers';
import { handleCapture, isYouTubeSender } from './captureHandler';
import { ConsentManager } from './consentManager';
import { buildVideoItem } from './engagement';
import { ExtensionStorage } from './extensionStorage';
import type { CaptureFields } from './types';

const ID = 'dQw4w9WgXcQ';
const WATCH = `https://www.youtube.com/watch?v=${ID}`;
const TAB = `${WATCH}&t=10s`;

function video(overrides: Partial<Parameters<typeof buildVideoItem>[0]> = {}): CaptureFields {
  return buildVideoItem({
    videoId: ID,
    sourceUrl: WATCH,
    title: 'A video',
    watchedSeconds: 30,
    durationSeconds: 200,
    threshold: 0.1,
    at: new Date('2026-11-03T12:00:00Z'),
    ...overrides,
  });
}

async function ready() {
  await signInAs();
  await ConsentManager.requestOptIn(['VIDEO']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
}

/** What the content script holds after an allowed `capture-check`. */
async function allowed() {
  const answer = await handleCapture({ type: 'capture-check', url: TAB });
  if (!('uid' in answer)) throw new Error('capture not allowed');
  return { uid: answer.uid, epoch: answer.epoch };
}

beforeEach(() => {
  fakeBrowser.reset();
});

describe('capture-check (R-3)', () => {
  test('returns the current threshold and continuation time when allowed', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ engagementThreshold: 0.3, continuationTimeSec: 8 });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toEqual({
      allowed: true,
      threshold: 0.3,
      continuationTimeSec: 8,
      uid: ALICE.uid,
      epoch: expect.any(Number),
    });
  });

  test('not allowed while paused', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toEqual({ allowed: false, reason: 'TRACKING_PAUSED' });
  });

  test('not allowed for a page that is not a video', async () => {
    await ready();
    expect(await handleCapture({ type: 'capture-check', url: 'https://www.youtube.com/' })).toEqual({
      allowed: false,
      reason: 'NOT_A_VIDEO',
    });
  });
});

describe('capture-video (R-10, R-14)', () => {
  test('a valid item is saved once to the active queue, with values computed here', async () => {
    await ready();
    const item = video();
    item.events[0]!.observedValue = 0.99; // a sender's claim is not trusted
    expect(await handleCapture({ type: 'capture-video', item, ...(await allowed()) })).toEqual({ saved: true });
    const queue = await ExtensionStorage.loadPending();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ platform: 'YOUTUBE', platformItemId: ID, sourceUrl: WATCH, title: 'A video' });
    expect(queue[0]!.events[0]).toMatchObject({ observedValue: 30 / 200, thresholdValue: 0.1, ruleVersion: 'watch-ratio-v1' });
  });

  test.each([
    ['paused', () => ExtensionStorage.updateSettings({ trackingPaused: true })],
    ['consent withdrawn', () => ConsentManager.revoke()],
    ['signed out', () => ExtensionStorage.setActiveAccount(null)],
    ['site excluded', () => ExtensionStorage.updateSettings({ excludedSites: ['youtube.com'] })],
    ['threshold raised', () => ExtensionStorage.updateSettings({ engagementThreshold: 0.5 })],
  ])('not saved when %s at save time', async (_name, change) => {
    await ready();
    const checked = await allowed();
    await change();
    expect(await handleCapture({ type: 'capture-video', item: video(), ...checked })).toMatchObject({ saved: false });
    await signInAs();
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('not saved below the 5 s gate', async () => {
    await ready();
    const item = video({ watchedSeconds: 3, durationSeconds: 20 });
    expect(await handleCapture({ type: 'capture-video', item, ...(await allowed()) })).toEqual({ saved: false });
  });

  const broken: Array<[string, (i: CaptureFields) => void]> = [
    ['ID not matching the URL', (i) => (i.platformItemId = 'aaaaaaaaaaa')],
    ['URL not normalized', (i) => (i.sourceUrl = TAB)],
    ['empty title', (i) => (i.title = '  ')],
    ['title too long', (i) => (i.title = 'x'.repeat(1001))],
    ['description too long', (i) => (i.description = 'x'.repeat(5001))],
    ['wrong metric', (i) => (i.events[0]!.metric = 'DWELL')],
    ['negative watched seconds', (i) => (i.events[0]!.watchedSeconds = -1)],
    ['infinite duration', (i) => (i.events[0]!.videoDurationSeconds = Infinity)],
    ['two events', (i) => i.events.push({ ...i.events[0]! })],
    ['ARTICLE type', (i) => (i.contentType = 'ARTICLE')],
  ];
  test.each(broken)('not saved with %s', async (_name, breakIt) => {
    await ready();
    const item = video();
    breakIt(item);
    expect(await handleCapture({ type: 'capture-video', item, ...(await allowed()) })).toMatchObject({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('a check made for one account cannot save into another account', async () => {
    await ready();
    const checked = await allowed();
    await signInAs(BOB); // Bob has no consent and tracking is paused
    expect(await handleCapture({ type: 'capture-video', item: video(), ...checked })).toEqual({ saved: false, stale: true });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('pausing and resuming, or renewing consent, voids earlier checks', async () => {
    await ready();
    const checked = await allowed();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    await ExtensionStorage.updateSettings({ trackingPaused: false });
    expect(await handleCapture({ type: 'capture-video', item: video(), ...checked })).toEqual({ saved: false, stale: true });
    expect(await handleCapture({ type: 'capture-video', item: video(), ...(await allowed()) })).toEqual({ saved: true });
  });

  test('a save racing a pause never lands after the pause', async () => {
    await ready();
    const checked = await allowed();
    const [answer] = await Promise.all([
      handleCapture({ type: 'capture-video', item: video(), ...checked }),
      ExtensionStorage.updateSettings({ trackingPaused: true }),
    ]);
    const queued = (await ExtensionStorage.loadPending()).length;
    expect(queued).toBe(answer && 'saved' in answer && answer.saved ? 1 : 0);
    expect(await ExtensionStorage.getSettings()).toMatchObject({ trackingPaused: true });
  });
});

describe('isYouTubeSender (R-14)', () => {
  const tab = { id: 1 };
  test('accepts only this extension, from a www.youtube.com tab', () => {
    expect(isYouTubeSender({ id: 'me', tab, url: TAB }, 'me')).toBe(true);
    // After in-page navigation Chrome still reports the URL the tab loaded with.
    expect(isYouTubeSender({ id: 'me', tab, url: 'https://www.youtube.com/' }, 'me')).toBe(true);
    expect(isYouTubeSender({ id: 'other', tab, url: TAB }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', url: TAB }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab, url: 'https://evil.example/watch?v=x' }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab, url: 'https://www.youtube.com.evil.example/' }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab }, 'me')).toBe(false);
  });
});
