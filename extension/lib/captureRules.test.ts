import { beforeEach, describe, expect, test } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { signInAs } from '../test/helpers';
import { decideCapture, isCaptureAllowed } from './captureRules';
import { isUrlAllowed, NEVER_CAPTURED_PATHS, youtubeVideoId, youtubeWatchUrl } from './urlRules';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';

const WATCH = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

describe('isUrlAllowed (R-2)', () => {
  test('an excluded host also excludes its subdomains, not look-alikes', () => {
    expect(isUrlAllowed(WATCH, ['youtube.com'])).toBe(false);
    expect(isUrlAllowed('https://notyoutube.com/a', ['youtube.com'])).toBe(true);
    expect(isUrlAllowed(WATCH, ['other.com'])).toBe(true);
  });

  test('host matching ignores case and stray dots', () => {
    expect(isUrlAllowed(WATCH, ['YouTube.COM'])).toBe(false);
    expect(isUrlAllowed('https://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ', ['.youtube.com'])).toBe(false);
  });

  test('fixed paths are never captured, only as the first segment', () => {
    expect(isUrlAllowed('https://example.com/account/billing', [])).toBe(false);
    expect(isUrlAllowed('https://example.com/accounting-basics', [])).toBe(true);
    expect(isUrlAllowed('https://example.com/blog/login', [])).toBe(true);
    for (const p of NEVER_CAPTURED_PATHS) {
      expect(isUrlAllowed(`https://example.com/${p}`, [])).toBe(false);
      expect(isUrlAllowed(`https://example.com/${p.toUpperCase()}/x`, [])).toBe(false);
    }
  });

  test('non-web and broken URLs are not allowed', () => {
    expect(isUrlAllowed('chrome://settings', [])).toBe(false);
    expect(isUrlAllowed('not a url', [])).toBe(false);
  });
});

describe('YouTube URLs (R-4, R-10)', () => {
  test.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/abcdefghijk', 'abcdefghijk'],
    ['https://www.youtube.com/shorts/abc-efg_ijk/', 'abc-efg_ijk'],
  ])('%s → %s', (url, id) => {
    expect(youtubeVideoId(url)).toBe(id);
  });

  test.each([
    'https://www.youtube.com/',
    'https://www.youtube.com/results?search_query=x',
    'https://www.youtube.com/@channel',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://example.com/watch?v=dQw4w9WgXcQ',
  ])('%s is not a video page', (url) => {
    expect(youtubeVideoId(url)).toBeNull();
  });

  test('watch URL format', () => {
    expect(youtubeWatchUrl('dQw4w9WgXcQ')).toBe(WATCH);
  });
});

describe('isCaptureAllowed (R-1)', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  async function ready() {
    await signInAs();
    await ConsentManager.requestOptIn(['VIDEO']);
    await ExtensionStorage.updateSettings({ trackingPaused: false });
  }

  test('allowed when signed in, consented, tracking on and the URL is allowed', async () => {
    await ready();
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toMatchObject({ engagementThreshold: 0.1, continuationTimeSec: 5 });
  });

  test('not when signed out', async () => {
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toBeNull();
  });

  test('not without consent for videos', async () => {
    await signInAs();
    await ConsentManager.requestOptIn(['ARTICLE']);
    await ExtensionStorage.updateSettings({ trackingPaused: false });
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toBeNull();
  });

  test('not after consent is withdrawn', async () => {
    await ready();
    await ConsentManager.revoke();
    await ExtensionStorage.updateSettings({ trackingPaused: false });
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toBeNull();
  });

  test('not while paused', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ trackingPaused: true });
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toBeNull();
  });

  test('not for an excluded site', async () => {
    await ready();
    await ExtensionStorage.updateSettings({ excludedSites: ['youtube.com'] });
    expect(await isCaptureAllowed(WATCH, 'VIDEO')).toBeNull();
  });

  test('decideCapture names the first thing that blocks capture', async () => {
    expect(await decideCapture(WATCH, 'VIDEO')).toEqual({ allowed: false, reason: 'SIGNED_OUT' });
    await signInAs();
    expect(await decideCapture(WATCH, 'VIDEO')).toEqual({ allowed: false, reason: 'NO_CONSENT' });
    await ConsentManager.requestOptIn(['VIDEO']);
    expect(await decideCapture(WATCH, 'VIDEO')).toEqual({ allowed: false, reason: 'TRACKING_PAUSED' });
    await ExtensionStorage.updateSettings({ trackingPaused: false, excludedSites: ['youtube.com'] });
    expect(await decideCapture(WATCH, 'VIDEO')).toEqual({ allowed: false, reason: 'EXCLUDED' });
    await ExtensionStorage.updateSettings({ excludedSites: [] });
    expect(await decideCapture(WATCH, 'VIDEO')).toMatchObject({ allowed: true });
  });
});
