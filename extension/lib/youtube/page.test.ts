// @vitest-environment-options {"url": "https://www.youtube.com/"}
// Small HTML fixtures shaped like YouTube's page. Real YouTube is covered by the
// manual checks M1–M10 in validation.md.
import { afterEach, describe, expect, test } from 'vitest';
import { currentVideoId, isAdShowing, isLive, mainVideo, onNavigate, readDescription, readTitle } from './page';

const ID = 'dQw4w9WgXcQ';

function page(path: string, body = '', head = '') {
  window.history.replaceState(null, '', path);
  document.head.innerHTML = head;
  document.body.innerHTML = body;
}

function setDuration(video: HTMLVideoElement, value: number) {
  Object.defineProperty(video, 'duration', { value, configurable: true });
}

afterEach(() => {
  page('/');
  document.title = '';
});

describe('title (R-11)', () => {
  test('drops the notification count and the YouTube suffix', () => {
    document.title = '(3) My video - YouTube';
    expect(readTitle()).toBe('My video');
    document.title = '(99+) Another - YouTube';
    expect(readTitle()).toBe('Another');
  });

  test('cut to 1000 characters', () => {
    document.title = `${'x'.repeat(1200)} - YouTube`;
    expect(readTitle()).toHaveLength(1000);
  });

  test('falls back to the watch-page heading, null when there is none', () => {
    document.title = 'YouTube';
    page(`/watch?v=${ID}`, '<ytd-watch-metadata><h1> Heading title </h1></ytd-watch-metadata>');
    expect(readTitle()).toBe('Heading title');
    page(`/watch?v=${ID}`);
    expect(readTitle()).toBeNull();
  });
});

describe('description (R-12)', () => {
  const head = (url: string, text: string) =>
    `<meta property="og:url" content="${url}"><meta name="description" content="${text}">`;

  test('read when og:url names the same video, cut to 5000', () => {
    page(`/watch?v=${ID}`, '', head(`https://www.youtube.com/watch?v=${ID}`, 'About it'));
    expect(readDescription(ID)).toBe('About it');
    page(`/watch?v=${ID}`, '', head(`https://www.youtube.com/watch?v=${ID}`, 'y'.repeat(6000)));
    expect(readDescription(ID)).toHaveLength(5000);
  });

  test('left out when the meta tags belong to another video or are missing', () => {
    page(`/watch?v=${ID}`, '', head('https://www.youtube.com/watch?v=aaaaaaaaaaa', 'Old video'));
    expect(readDescription(ID)).toBeUndefined();
    page(`/watch?v=${ID}`);
    expect(readDescription(ID)).toBeUndefined();
  });
});

describe('player (R-4, R-5, R-8)', () => {
  const watchPlayer = (classes = '') =>
    `<div id="movie_player" class="html5-video-player ${classes}"><video class="html5-main-video"></video></div>`;

  test('video ID for watch and Shorts pages', () => {
    page(`/watch?v=${ID}&t=5s`);
    expect(currentVideoId()).toBe(ID);
    page(`/shorts/${ID}`);
    expect(currentVideoId()).toBe(ID);
    page('/feed/subscriptions');
    expect(currentVideoId()).toBeNull();
  });

  test('main video on watch and Shorts pages', () => {
    page(`/watch?v=${ID}`, watchPlayer());
    expect(mainVideo()).toBe(document.querySelector('#movie_player video'));
    page(
      `/shorts/${ID}`,
      '<ytd-reel-video-renderer><video id="old"></video></ytd-reel-video-renderer>' +
        '<ytd-reel-video-renderer is-active><div class="html5-video-player"><video id="active"></video></div></ytd-reel-video-renderer>',
    );
    expect(mainVideo()?.id).toBe('active');
  });

  test('watch page: the watch player wins over a hover-preview player earlier in the page', () => {
    page(
      `/watch?v=${ID}`,
      '<ytd-video-preview><div id="movie_player" class="html5-video-player"><video id="preview"></video></div></ytd-video-preview>' +
        '<ytd-watch-flexy><div id="movie_player" class="html5-video-player"><video id="watch" class="html5-main-video"></video></div></ytd-watch-flexy>',
    );
    expect(mainVideo()?.id).toBe('watch');
  });

  test('Shorts: the active Short wins over an earlier #shorts-player', () => {
    page(
      `/shorts/${ID}`,
      '<div id="shorts-player"><video id="stale"></video></div>' +
        '<ytd-reel-video-renderer is-active><video id="active"></video></ytd-reel-video-renderer>',
    );
    expect(mainVideo()?.id).toBe('active');
  });

  test('isAdShowing follows the ad-showing class', () => {
    page(`/watch?v=${ID}`, watchPlayer('ad-showing'));
    expect(isAdShowing(mainVideo()!)).toBe(true);
    page(`/watch?v=${ID}`, watchPlayer());
    expect(isAdShowing(mainVideo()!)).toBe(false);
  });

  test('isLive for an infinite duration or the live class', () => {
    page(`/watch?v=${ID}`, watchPlayer());
    const v = mainVideo()!;
    setDuration(v, Infinity);
    expect(isLive(v)).toBe(true);
    setDuration(v, 300);
    expect(isLive(v)).toBe(false);
    setDuration(v, NaN); // not loaded yet
    expect(isLive(v)).toBe(false);
    page(`/watch?v=${ID}`, watchPlayer('ytp-live'));
    const live = mainVideo()!;
    setDuration(live, 300);
    expect(isLive(live)).toBe(true);

    // As seen on YouTube (M7): finite length, the time display marked ytp-live, and a
    // "Live" badge button that every player has.
    const display = (classes: string) =>
      `<ytd-watch-flexy><div id="movie_player" class="html5-video-player"><video class="html5-main-video"></video>` +
      `<div class="${classes}"></div><button class="ytp-live-badge ytp-button">Live</button></div></ytd-watch-flexy>`;
    page(`/watch?v=${ID}`, display('ytp-time-display notranslate ytp-live'));
    setDuration(mainVideo()!, 19311.5);
    expect(isLive(mainVideo()!)).toBe(true);
    page(`/watch?v=${ID}`, display('ytp-time-display notranslate'));
    setDuration(mainVideo()!, 500.821);
    expect(isLive(mainVideo()!)).toBe(false);
  });
});

test('onNavigate fires on yt-navigate-finish only when the URL changed', () => {
  page(`/watch?v=${ID}`);
  let calls = 0;
  const stop = onNavigate(() => calls++);
  document.dispatchEvent(new Event('yt-navigate-finish'));
  expect(calls).toBe(0);
  window.history.pushState(null, '', '/watch?v=aaaaaaaaaaa');
  document.dispatchEvent(new Event('yt-navigate-finish'));
  expect(calls).toBe(1);
  stop();
  window.history.pushState(null, '', '/');
  document.dispatchEvent(new Event('yt-navigate-finish'));
  expect(calls).toBe(1);
});
