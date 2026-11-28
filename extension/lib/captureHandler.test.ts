import { beforeEach, describe, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ALICE, BOB, signInAs } from '../test/helpers';
import { handleCapture, isArticleSender, isSenderAllowed, isYouTubeSender } from './captureHandler';
import { ConsentManager } from './consentManager';
import { buildArticleItem, buildVideoItem } from './engagement';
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
  const tab = { incognito: false };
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

// ---- BAC-49: articles ----

const PAGE = 'https://blog.example.com/2026/a-post';
const ARTICLE_TAB = `${PAGE}?utm_source=x#intro`;
const SENDER_ORIGIN = 'https://blog.example.com';
const OWN = ['https://app.topictrail.eu', 'https://api.topictrail.eu'];
const ctx = { senderOrigin: SENDER_ORIGIN, ownOrigins: OWN };

function article(overrides: Partial<Parameters<typeof buildArticleItem>[0]> = {}): CaptureFields {
  return buildArticleItem({
    sourceUrl: PAGE,
    title: 'A post',
    description: 'About things',
    activeDwellSeconds: 42,
    scrollDepthRatio: 0.5,
    at: new Date('2026-11-23T12:00:00Z'),
    ...overrides,
  });
}

async function articleReady(types: Array<'VIDEO' | 'ARTICLE'> = ['ARTICLE']) {
  await signInAs();
  await ConsentManager.requestOptIn(types);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
}

const articleCheck = (url = ARTICLE_TAB) =>
  handleCapture({ type: 'capture-check', url, contentType: 'ARTICLE' }, ctx);

async function articleAllowed() {
  const answer = await articleCheck();
  if (!('uid' in answer)) throw new Error('capture not allowed');
  return { uid: answer.uid, epoch: answer.epoch };
}

describe('capture-check for ARTICLE (BAC-49 R-1, R-4)', () => {
  test('allowed: uid and epoch, no settings', async () => {
    await articleReady();
    expect(await articleCheck()).toEqual({ allowed: true, uid: ALICE.uid, epoch: expect.any(Number) });
  });

  test('gate order: signed out, no ARTICLE consent, paused, excluded', async () => {
    expect(await articleCheck()).toEqual({ allowed: false, reason: 'SIGNED_OUT' });
    await articleReady(['VIDEO']);
    expect(await articleCheck()).toEqual({ allowed: false, reason: 'NO_CONSENT' });
    await articleReady();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    expect(await articleCheck()).toEqual({ allowed: false, reason: 'TRACKING_PAUSED' });
    await ExtensionStorage.updateSettings({ trackingPaused: false, excludedSites: ['example.com'] });
    expect(await articleCheck()).toEqual({ allowed: false, reason: 'EXCLUDED' });
  });

  test.each([
    'https://www.youtube.com/@channel',
    'https://www.google.com/search?q=x',
    'https://app.topictrail.eu/topics',
    'https://api.topictrail.eu/v1/items',
  ])('not allowed for %s (R-2, R-3)', async (url) => {
    await articleReady();
    expect(await articleCheck(url)).toMatchObject({ allowed: false });
  });

  test('video checks are unchanged', async () => {
    await articleReady(['VIDEO', 'ARTICLE']);
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toMatchObject({ allowed: true, threshold: 0.1 });
    expect(await handleCapture({ type: 'capture-check', url: PAGE })).toEqual({ allowed: false, reason: 'NOT_A_VIDEO' });
  });
});

describe('capture-article (BAC-49 R-12, R-18, R-19)', () => {
  const save = async (
    item: CaptureFields,
    checked: { uid: string; epoch: number },
    context: { senderOrigin?: string; ownOrigins: string[] } = ctx,
  ) => handleCapture({ type: 'capture-article', item, ...checked }, context);

  test('a valid item is saved once with the background\'s own thresholds and rule version', async () => {
    await articleReady();
    const item = article();
    for (const e of item.events) {
      e.thresholdValue = 0;
      e.ruleVersion = 'web-dwell-scroll-v1'; // an old or made-up version from the sender is ignored (BAC-78 R-9)
      e.observedValue = 999;
    }
    expect(await save(item, await articleAllowed())).toEqual({ saved: true });
    const queue = await ExtensionStorage.loadPending();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ platform: 'WEB', contentType: 'ARTICLE', sourceUrl: PAGE, title: 'A post', description: 'About things' });
    expect(queue[0]).not.toHaveProperty('platformItemId');
    expect(queue[0]!.events).toEqual([
      expect.objectContaining({ metric: 'DWELL', observedValue: 42, thresholdValue: 30, ruleVersion: 'web-dwell-scroll-v2', activeDwellSeconds: 42 }),
      expect.objectContaining({ metric: 'SCROLL_DEPTH', observedValue: 0.5, thresholdValue: 0.25, ruleVersion: 'web-dwell-scroll-v2', scrollDepthRatio: 0.5 }),
    ]);
  });

  const broken: Array<[string, (i: CaptureFields) => void]> = [
    ['one event only', (i) => i.events.pop()],
    ['two DWELL events', (i) => (i.events[1] = { ...i.events[0]! })],
    ['scrollDepthRatio 1.2', (i) => (i.events[1]!.scrollDepthRatio = 1.2)],
    ['scrollDepthRatio NaN', (i) => (i.events[1]!.scrollDepthRatio = Number.NaN)],
    ['activeDwellSeconds Infinity', (i) => (i.events[0]!.activeDwellSeconds = Infinity)],
    ['empty title', (i) => (i.title = '  ')],
    ['title of 1001 characters', (i) => (i.title = 'x'.repeat(1001))],
    ['description of 5001 characters', (i) => (i.description = 'x'.repeat(5001))],
    ['a platformItemId', (i) => (i.platformItemId = 'abc')],
    ['a URL with a query', (i) => (i.sourceUrl = `${PAGE}?a=1`)],
    ['a URL with a fragment', (i) => (i.sourceUrl = `${PAGE}#x`)],
    ['platform YOUTUBE', (i) => (i.platform = 'YOUTUBE')],
    ['contentType VIDEO', (i) => (i.contentType = 'VIDEO')],
    ['an invalid date', (i) => (i.capturedAt = 'yesterday')],
    ['a never-captured path', (i) => (i.sourceUrl = 'https://blog.example.com/login')],
  ];
  test.each(broken)('refused with %s', async (_name, breakIt) => {
    await articleReady();
    const item = article();
    breakIt(item);
    expect(await save(item, await articleAllowed())).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test.each([
    ['dwell 29 s', { activeDwellSeconds: 29 }],
    ['depth 0.24', { scrollDepthRatio: 0.24 }],
  ])('below the rule (%s) → saved: false, nothing stored', async (_name, values) => {
    await articleReady();
    expect(await save(article(values), await articleAllowed())).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('an item URL on another origin than the sender tab is refused', async () => {
    await articleReady();
    const checked = await articleAllowed();
    expect(await save(article(), checked, { ...ctx, senderOrigin: 'https://evil.example' })).toEqual({ saved: false });
    const noOrigin: { senderOrigin?: string; ownOrigins: string[] } = { ownOrigins: OWN };
    expect(await save(article(), checked, noOrigin)).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test.each([
    ['paused', () => ExtensionStorage.updateSettings({ trackingPaused: true })],
    ['consent withdrawn', () => ConsentManager.revoke()],
    ['site excluded', () => ExtensionStorage.updateSettings({ excludedSites: ['example.com'] })],
  ])('stale when %s between check and save; queue unchanged', async (_name, change) => {
    await articleReady();
    const checked = await articleAllowed();
    await change();
    expect(await save(article(), checked)).toEqual({ saved: false, stale: true });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('account switched between check and save → stale, nothing in either queue', async () => {
    await articleReady();
    const checked = await articleAllowed();
    await signInAs(BOB);
    expect(await save(article(), checked)).toEqual({ saved: false, stale: true });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
    await signInAs(ALICE);
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('signed out between check and save → stale, nothing stored', async () => {
    await articleReady();
    const checked = await articleAllowed();
    await ExtensionStorage.setActiveAccount(null);
    expect(await save(article(), checked)).toEqual({ saved: false, stale: true });
    await signInAs();
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });
});

describe('sender checks (BAC-49 R-5, R-17)', () => {
  const tab = { incognito: false };
  test('isArticleSender: own extension, from a normal http(s) tab that is not YouTube', () => {
    expect(isArticleSender({ id: 'me', tab, url: ARTICLE_TAB }, 'me')).toBe(true);
    expect(isArticleSender({ id: 'me', tab, url: 'http://example.com/' }, 'me')).toBe(true);
    expect(isArticleSender({ id: 'other', tab, url: ARTICLE_TAB }, 'me')).toBe(false);
    expect(isArticleSender({ id: 'me', url: ARTICLE_TAB }, 'me')).toBe(false);
    expect(isArticleSender({ id: 'me', tab, url: 'chrome://settings' }, 'me')).toBe(false);
    expect(isArticleSender({ id: 'me', tab, url: 'https://www.youtube.com/' }, 'me')).toBe(false);
    expect(isArticleSender({ id: 'me', tab: { incognito: true }, url: ARTICLE_TAB }, 'me')).toBe(false);
    expect(isArticleSender({ id: 'me', tab }, 'me')).toBe(false);
  });

  test('isYouTubeSender refuses an incognito tab', () => {
    expect(isYouTubeSender({ id: 'me', tab: { incognito: true }, url: TAB }, 'me')).toBe(false);
    expect(isYouTubeSender({ id: 'me', tab, url: TAB }, 'me')).toBe(true);
  });

  test('routing: article messages need the article sender, video messages the YouTube sender', () => {
    const yt = { id: 'me', tab, url: TAB };
    const web = { id: 'me', tab, url: ARTICLE_TAB };
    const articleMsgs = [
      { type: 'capture-check' as const, url: ARTICLE_TAB, contentType: 'ARTICLE' as const },
      { type: 'capture-article' as const, item: article(), uid: 'u', epoch: 1 },
    ];
    const videoMsgs = [
      { type: 'capture-check' as const, url: TAB },
      { type: 'capture-check' as const, url: TAB, contentType: 'VIDEO' as const },
      { type: 'capture-video' as const, item: video(), uid: 'u', epoch: 1 },
    ];
    for (const m of articleMsgs) {
      expect(isSenderAllowed(m, web, 'me')).toBe(true);
      expect(isSenderAllowed(m, yt, 'me')).toBe(false);
    }
    for (const m of videoMsgs) {
      expect(isSenderAllowed(m, yt, 'me')).toBe(true);
      expect(isSenderAllowed(m, web, 'me')).toBe(false);
    }
  });
});

// ---- BAC-48: the rule clamp and exclusions end to end ----

describe('the video rule is never weaker than BAC-7 (BAC-48 R-16, R-17)', () => {
  const alice = () => ExtensionStorage.forAccount(ALICE.uid);

  test('a stored 0 and 0 is answered as 0.1 and 5', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ engagementThreshold: 0, continuationTimeSec: 0 });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toMatchObject({ allowed: true, threshold: 0.1, continuationTimeSec: 5 });
  });

  test('with a stored 0 and 0, 3 s of a 100 s video is refused and 10 s is saved with thresholdValue 0.1', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ engagementThreshold: 0, continuationTimeSec: 0 });
    const checked = await allowed();
    const short = video({ watchedSeconds: 3, durationSeconds: 100, threshold: 0 });
    expect(await handleCapture({ type: 'capture-video', item: short, ...checked })).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
    const enough = video({ watchedSeconds: 10, durationSeconds: 100, threshold: 0 });
    expect(await handleCapture({ type: 'capture-video', item: enough, ...checked })).toEqual({ saved: true });
    expect((await ExtensionStorage.loadPending())[0]!.events[0]).toMatchObject({ thresholdValue: 0.1 });
  });

  test('a stricter stored rule is used as it is: 0.5 and 30 is answered, and a video at 40 % is refused', async () => {
    await ready();
    await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toMatchObject({ allowed: true, threshold: 0.5, continuationTimeSec: 30 });
    const item = video({ watchedSeconds: 40, durationSeconds: 100 });
    expect(await handleCapture({ type: 'capture-video', item, ...(await allowed()) })).toEqual({ saved: false });
    const enough = video({ watchedSeconds: 60, durationSeconds: 100 });
    expect(await handleCapture({ type: 'capture-video', item: enough, ...(await allowed()) })).toEqual({ saved: true });
    expect((await ExtensionStorage.loadPending())[0]!.events[0]).toMatchObject({ thresholdValue: 0.5 });
  });

  test('a rule raised between the check and the save applies at the save, with the same epoch', async () => {
    await ready();
    const checked = await allowed();
    await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
    expect(await alice().getEpoch()).toBe(checked.epoch);
    const item = video({ watchedSeconds: 20, durationSeconds: 100 });
    expect(await handleCapture({ type: 'capture-video', item, ...checked })).toEqual({ saved: false });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });
});

describe('an exclusion saved after the check stops the capture (BAC-48 R-5, R-11)', () => {
  const alice = () => ExtensionStorage.forAccount(ALICE.uid);

  test('video: the old epoch is stale, a new check says EXCLUDED, the queue is unchanged', async () => {
    await ready();
    const checked = await allowed();
    await alice().excludeSite('youtube.com');
    expect(await handleCapture({ type: 'capture-video', item: video(), ...checked })).toEqual({ saved: false, stale: true });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toEqual({ allowed: false, reason: 'EXCLUDED' });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('article: the old epoch is stale, a new check says EXCLUDED, the queue is unchanged', async () => {
    await articleReady();
    const checked = await articleAllowed();
    await alice().excludeSite('example.com');
    expect(await handleCapture({ type: 'capture-article', item: article(), ...checked }, ctx)).toEqual({ saved: false, stale: true });
    expect(await articleCheck()).toEqual({ allowed: false, reason: 'EXCLUDED' });
    expect(await ExtensionStorage.loadPending()).toEqual([]);
  });

  test('a pause after the check refuses the save as stale and the next check says TRACKING_PAUSED', async () => {
    await ready();
    const checked = await allowed();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    expect(await handleCapture({ type: 'capture-video', item: video(), ...checked })).toEqual({ saved: false, stale: true });
    expect(await handleCapture({ type: 'capture-check', url: TAB })).toEqual({ allowed: false, reason: 'TRACKING_PAUSED' });
  });
});
