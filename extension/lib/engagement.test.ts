import { describe, expect, test } from 'vitest';
import { schemaErrors } from '../test/openapi';
import {
  buildArticleItem,
  buildVideoItem,
  isArticleEngaged,
  isEngaged,
  type PlaybackReading,
  ratio,
  WatchTracker,
  WEB_DWELL_SCROLL_RULE,
} from './engagement';
import { PROVISIONAL_RULE } from './webpage/engagementProbe';

const RULE = { threshold: 0.1, continuationTimeSec: 5 };
const on: Omit<PlaybackReading, 'position'> = { playing: true, visible: true, adShowing: false };

/** Feeds readings every `step` seconds from `from` to `to`. */
function play(t: WatchTracker, from: number, to: number, step = 0.25, state: Partial<PlaybackReading> = {}) {
  for (let p = from; p <= to + 1e-9; p += step) t.observe({ ...on, ...state, position: p });
}

describe('WatchTracker (R-5)', () => {
  test('continuous play from 0 to 30 s counts 30 s', () => {
    const t = new WatchTracker();
    play(t, 0, 30);
    expect(t.watchedSeconds).toBeCloseTo(30);
  });

  test('a seek forward adds nothing; watching after it counts again', () => {
    const t = new WatchTracker();
    play(t, 0, 10);
    play(t, 70, 80);
    expect(t.watchedSeconds).toBeCloseTo(20);
  });

  test('a seek back adds nothing; replaying adds again', () => {
    const t = new WatchTracker();
    play(t, 0, 10);
    play(t, 0, 10);
    expect(t.watchedSeconds).toBeCloseTo(20);
  });

  test('a step just over 2 s is a seek; exactly 2 s counts', () => {
    const t = new WatchTracker();
    t.observe({ ...on, position: 0 });
    t.observe({ ...on, position: 2 });
    t.observe({ ...on, position: 4.01 });
    expect(t.watchedSeconds).toBeCloseTo(2);
  });

  test.each([
    ['paused', { playing: false }],
    ['hidden', { visible: false }],
    ['during an ad', { adShowing: true }],
  ])('nothing counts while %s', (_name, state) => {
    const t = new WatchTracker();
    play(t, 0, 30, 0.25, state);
    expect(t.watchedSeconds).toBe(0);
  });

  test('the step that ends in a pause counts; time while paused does not', () => {
    const t = new WatchTracker();
    play(t, 0, 4.75);
    t.observe({ ...on, playing: false, position: 4.95 }); // paused 0.2 s after the last timeupdate
    t.observe({ ...on, playing: false, position: 4.95 });
    expect(t.watchedSeconds).toBeCloseTo(4.95);
    play(t, 4.95, 5.2); // resuming adds the next steps only
    expect(t.watchedSeconds).toBeCloseTo(5.2);
  });

  test('the step that ends the video counts', () => {
    const t = new WatchTracker();
    play(t, 0, 5.8);
    t.observe({ ...on, playing: false, position: 6 }); // `ended`: paused at the full length
    expect(t.watchedSeconds).toBeCloseTo(6);
  });

  test.each([
    ['a seek', { playing: false, position: 30 }],
    ['the tab being hidden', { playing: false, visible: false, position: 5 }],
    ['an ad', { playing: false, adShowing: true, position: 5 }],
  ])('a pause step does not count after %s', (_name, last) => {
    const t = new WatchTracker();
    play(t, 0, 4.75);
    t.observe({ ...on, ...last });
    expect(t.watchedSeconds).toBeCloseTo(4.75);
  });

  test('hidden time in the middle is left out', () => {
    const t = new WatchTracker();
    play(t, 0, 10);
    play(t, 10.25, 50, 0.25, { visible: false });
    play(t, 50.25, 60);
    // 0–10 s, then 50.25–60 s; the steps into and out of the hidden part don't count.
    expect(t.watchedSeconds).toBeCloseTo(10 + 9.75);
  });

  test('the first reading after an ad adds nothing, even a small step', () => {
    const t = new WatchTracker();
    t.observe({ ...on, adShowing: true, position: 14.5 });
    t.observe({ ...on, position: 15 });
    expect(t.watchedSeconds).toBe(0);
    t.observe({ ...on, position: 15.25 });
    expect(t.watchedSeconds).toBeCloseTo(0.25);
  });

  test('non-finite positions are ignored', () => {
    const t = new WatchTracker();
    t.observe({ ...on, position: NaN });
    t.observe({ ...on, position: 1 });
    t.observe({ ...on, position: 1.5 });
    expect(t.watchedSeconds).toBeCloseTo(0.5);
  });
});

describe('ratio and isEngaged (R-6 to R-8)', () => {
  test('ratio is capped at 1 after watching a 20 s video three times', () => {
    const t = new WatchTracker();
    for (let i = 0; i < 3; i++) play(t, 0, 20);
    expect(t.watchedSeconds).toBeCloseTo(60);
    expect(ratio(t.watchedSeconds, 20)).toBe(1);
  });

  test('600 s video: 59 s is not enough, 60 s is', () => {
    expect(isEngaged(59, 600, RULE)).toBe(false);
    expect(isEngaged(60, 600, RULE)).toBe(true);
  });

  test('20 s Short: 2 s reaches the ratio but not the 5 s gate', () => {
    expect(isEngaged(2, 20, RULE)).toBe(false);
    expect(isEngaged(5, 20, RULE)).toBe(true);
  });

  test('3 s video: the gate is the whole video', () => {
    expect(isEngaged(2.9, 3, RULE)).toBe(false);
    expect(isEngaged(3, 3, RULE)).toBe(true);
  });

  test('threshold 0 still needs the gate; continuation 0 leaves only the ratio', () => {
    expect(isEngaged(4, 600, { threshold: 0, continuationTimeSec: 5 })).toBe(false);
    expect(isEngaged(5, 600, { threshold: 0, continuationTimeSec: 5 })).toBe(true);
    expect(isEngaged(60, 600, { threshold: 0.1, continuationTimeSec: 0 })).toBe(true);
    expect(isEngaged(59, 600, { threshold: 0.1, continuationTimeSec: 0 })).toBe(false);
  });

  test.each([Infinity, NaN, 0, -10])('duration %s is never engaged', (duration) => {
    expect(isEngaged(1000, duration, RULE)).toBe(false);
    expect(ratio(1000, duration)).toBe(0);
  });
});

test('buildVideoItem gives the R-10 fields and a valid upload item', () => {
  const at = new Date('2026-11-03T12:00:00Z');
  const item = buildVideoItem({
    videoId: 'dQw4w9WgXcQ',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'A video',
    description: 'About it',
    watchedSeconds: 30,
    durationSeconds: 212,
    threshold: 0.1,
    at,
  });
  expect(item).toMatchObject({
    platform: 'YOUTUBE',
    platformItemId: 'dQw4w9WgXcQ',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    contentType: 'VIDEO',
    title: 'A video',
    description: 'About it',
    capturedAt: at.toISOString(),
  });
  expect(item.events).toEqual([
    {
      occurredAt: at.toISOString(),
      metric: 'WATCH_RATIO',
      observedValue: 30 / 212,
      thresholdValue: 0.1,
      ruleVersion: 'watch-ratio-v1',
      watchedSeconds: 30,
      videoDurationSeconds: 212,
    },
  ]);
  const upload = { items: [{ ...item, clientItemId: crypto.randomUUID(), archiveGeneration: 0 }] };
  expect(schemaErrors('UploadRequest', upload)).toBeNull();
});

test('buildVideoItem leaves out a missing description', () => {
  const item = buildVideoItem({
    videoId: 'dQw4w9WgXcQ',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'A video',
    watchedSeconds: 30,
    durationSeconds: 212,
    threshold: 0.1,
    at: new Date(),
  });
  expect('description' in item).toBe(false);
});

// BAC-49: the BAC-7 web rule, one source with the probe.
describe('web-dwell-scroll-v2 (BAC-49 R-7, R-12)', () => {
  test('constants come from the probe rule', () => {
    expect(WEB_DWELL_SCROLL_RULE).toEqual({ version: 'web-dwell-scroll-v2', minimumDwellSeconds: 30, minimumScrollDepth: 0.25 });
    expect(WEB_DWELL_SCROLL_RULE.version).toBe(PROVISIONAL_RULE.version);
    expect(WEB_DWELL_SCROLL_RULE.minimumDwellSeconds).toBe(PROVISIONAL_RULE.minimumDwellSeconds);
    expect(WEB_DWELL_SCROLL_RULE.minimumScrollDepth).toBe(PROVISIONAL_RULE.minimumScrollDepth);
  });

  test('isArticleEngaged needs 30 s and 25 %', () => {
    expect(isArticleEngaged(30, 0.25)).toBe(true);
    expect(isArticleEngaged(29.9, 1)).toBe(false);
    expect(isArticleEngaged(300, 0.24)).toBe(false);
    expect(isArticleEngaged(Number.NaN, 1)).toBe(false);
    expect(isArticleEngaged(30, Number.NaN)).toBe(false);
    expect(isArticleEngaged(30, 1.2)).toBe(false);
  });

  test('buildArticleItem gives a WEB/ARTICLE item with two events that matches the API spec', () => {
    const item = buildArticleItem({
      sourceUrl: 'https://ex.com/a',
      title: 'A post',
      description: 'About things',
      activeDwellSeconds: 42,
      scrollDepthRatio: 0.5,
      at: new Date('2026-11-23T12:00:00Z'),
    });
    expect(item).toEqual({
      platform: 'WEB',
      sourceUrl: 'https://ex.com/a',
      title: 'A post',
      description: 'About things',
      contentType: 'ARTICLE',
      capturedAt: '2026-11-23T12:00:00.000Z',
      events: [
        {
          occurredAt: '2026-11-23T12:00:00.000Z',
          metric: 'DWELL',
          observedValue: 42,
          thresholdValue: 30,
          ruleVersion: 'web-dwell-scroll-v2',
          activeDwellSeconds: 42,
        },
        {
          occurredAt: '2026-11-23T12:00:00.000Z',
          metric: 'SCROLL_DEPTH',
          observedValue: 0.5,
          thresholdValue: 0.25,
          ruleVersion: 'web-dwell-scroll-v2',
          scrollDepthRatio: 0.5,
        },
      ],
    });
    expect('platformItemId' in item).toBe(false);
    const upload = { items: [{ ...item, clientItemId: crypto.randomUUID(), archiveGeneration: 0 }] };
    expect(schemaErrors('UploadRequest', upload)).toBeNull();
    const noDescription = buildArticleItem({
      sourceUrl: 'https://ex.com/a',
      title: 'A post',
      activeDwellSeconds: 42,
      scrollDepthRatio: 0.5,
      at: new Date(),
    });
    expect(noDescription).not.toHaveProperty('description');
  });
});
