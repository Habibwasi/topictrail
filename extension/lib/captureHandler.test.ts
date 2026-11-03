import { beforeEach, describe, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { signInAs } from '../test/helpers';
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

beforeEach(() => {
  fakeBrowser.reset();
});

describe('capture-check (R-3)', () => {
  test('returns the current threshold and continuation time when allowed', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ engagementThreshold: 0.3, continuationTimeSec: 8 });
    expect(await handleCapture({ type: 'capture-check', url: TAB }, TAB)).toEqual({
      allowed: true,
      threshold: 0.3,
      continuationTimeSec: 8,
    });
  });

  test('not allowed while paused', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    expect(await handleCapture({ type: 'capture-check', url: TAB }, TAB)).toEqual({ allowed: false });
  });

  test('not allowed for a URL other than the sending tab', async () => {
    await ready();
    expect(await handleCapture({ type: 'capture-check', url: WATCH }, 'https://www.youtube.com/')).toEqual({
      allowed: false,
    });
  });
});

describe('capture-video (R-10, R-14)', () => {
  test('a valid item is saved once to the active queue, with values computed here', async () => {
    await ready();
    const item = video();
    item.events[0]!.observedValue = 0.99; // a sender's claim is not trusted
    expect(await handleCapture({ type: 'capture-video', item }, TAB)).toEqual({ saved: true });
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
    await change();
    expect(await handleCapture({ type: 'capture-video', item: video() }, TAB)).toEqual({ saved: false });
    await signInAs();
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('not saved below the 5 s gate', async () => {
    await ready();
    const item = video({ watchedSeconds: 3, durationSeconds: 20 });
    expect(await handleCapture({ type: 'capture-video', item }, TAB)).toEqual({ saved: false });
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
    expect(await handleCapture({ type: 'capture-video', item }, TAB)).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('not saved when the tab now shows another video (R-13)', async () => {
    await ready();
    const other = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
    expect(await handleCapture({ type: 'capture-video', item: video() }, other)).toEqual({ saved: false });
  });
});

describe('isYouTubeSender (R-14)', () => {
  const tab = { id: 1 };
  test('accepts only this extension, from a www.youtube.com tab', () => {
    expect(isYouTubeSender({ id: 'me', tab, url: TAB }, 'me')).toBe(true);
    expect(isYouTubeSender({ id: 'other', tab, url: TAB }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', url: TAB }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab, url: 'https://evil.example/watch?v=x' }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab, url: 'https://www.youtube.com.evil.example/' }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab }, 'me')).toBe(false);
  });
});
