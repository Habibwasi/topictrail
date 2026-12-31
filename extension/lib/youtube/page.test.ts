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

describe('description after in-app navigation (BAC-72)', () => {
  const OLD = 'pgv4zlWtagg';
  const TITLE = "Why Russia and China aren't really best friends | DW News";
  const staleHead =
    `<meta property="og:url" content="https://www.youtube.com/watch?v=${OLD}">` +
    '<meta name="description" content="The first video">';
  // Shaped like the watch page seen on YouTube on 2026-11-18.
  const watchPage = (opts: { videoId?: string; heading?: string; snippet?: string; expanded?: string; placeholder?: string } = {}) =>
    `<ytd-watch-flexy video-id="${opts.videoId ?? ID}"><ytd-watch-metadata>` +
    `<h1><yt-formatted-string>${opts.heading ?? TITLE}</yt-formatted-string></h1>` +
    '<div id="info-container">1.2M views  3 days ago</div>' +
    '<ytd-text-inline-expander id="description-inline-expander">' +
    `<div id="expanded"><yt-attributed-string>${opts.expanded ?? ''}</yt-attributed-string></div>` +
    '<div id="snippet"><span id="snippet-text"><yt-attributed-string id="attributed-snippet-text">' +
    `<span>${opts.snippet ?? 'Does Russia have a China problem?'}</span></yt-attributed-string></span></div>` +
    '<tp-yt-paper-button id="expand">...more</tp-yt-paper-button>' +
    `</ytd-text-inline-expander>${opts.placeholder ?? ''}</ytd-watch-metadata></ytd-watch-flexy>`;

  function navigated(body: string, title = `(8) ${TITLE} - YouTube`) {
    page(`/watch?v=${ID}`, body, staleHead);
    document.title = title;
  }

  test('direct load still uses the meta description', () => {
    page(`/watch?v=${ID}`, watchPage(), `<meta property="og:url" content="https://www.youtube.com/watch?v=${ID}"><meta name="description" content="Meta text">`);
    document.title = `${TITLE} - YouTube`;
    expect(readDescription(ID)).toBe('Meta text');
  });

  test('stale meta tags: reads the description box of the current video', () => {
    navigated(watchPage());
    expect(readDescription(ID)).toBe('Does Russia have a China problem?');
  });

  test('prefers the expanded text once "…more" was clicked', () => {
    navigated(watchPage({ expanded: 'Full text.\nSecond line.' }));
    expect(readDescription(ID)).toBe('Full text.\nSecond line.');
  });

  test('leaves out the views line and the "…more" button, collapses spaces, cuts to 5000', () => {
    navigated(watchPage({ snippet: '  One   two\t three \n\n\n\nFour  ' }));
    expect(readDescription(ID)).toBe('One two three\n\nFour');
    navigated(watchPage({ snippet: 'z'.repeat(6000) }));
    expect(readDescription(ID)).toHaveLength(5000);
  });

  test('half-redrawn page: new video-id, old heading → none', () => {
    navigated(watchPage({ heading: 'The first video title', snippet: 'The first video' }));
    expect(readDescription(ID)).toBeUndefined();
  });

  test('video-id names another video → none', () => {
    navigated(watchPage({ videoId: OLD }));
    expect(readDescription(ID)).toBeUndefined();
  });

  test('bare "YouTube" title → box not used', () => {
    navigated(watchPage({ heading: 'YouTube' }), 'YouTube');
    expect(readDescription(ID)).toBeUndefined();
  });

  test('no description box, or an empty one → none', () => {
    navigated(`<ytd-watch-flexy video-id="${ID}"><ytd-watch-metadata><h1>${TITLE}</h1></ytd-watch-metadata></ytd-watch-flexy>`);
    expect(readDescription(ID)).toBeUndefined();
    navigated(watchPage({ snippet: '   ' }));
    expect(readDescription(ID)).toBeUndefined();
  });

  describe('video without a description (BAC-97)', () => {
    // Shaped like the watch page seen on YouTube on 2026-12-18: the placeholder is shown and the
    // hidden box keeps the previous video's text.
    const placeholder = (text: string, attributes = '') =>
      `<yt-formatted-string id="description-placeholder" ${attributes}>${text}</yt-formatted-string>`;
    const SHOWN = placeholder('No description has been added to this video.');
    const HIDDEN = placeholder('', 'hidden is-empty');

    test('placeholder shown, previous preview left in the box → none', () => {
      navigated(watchPage({ snippet: 'The first video', placeholder: SHOWN }));
      expect(readDescription(ID)).toBeUndefined();
    });

    test('placeholder shown, previous expanded text left in the box → none', () => {
      navigated(watchPage({ snippet: 'The first video', expanded: 'The first video, in full', placeholder: SHOWN }));
      expect(readDescription(ID)).toBeUndefined();
    });

    test('placeholder in another language → none', () => {
      navigated(watchPage({ snippet: 'The first video', placeholder: placeholder('Der er ikke tilføjet en beskrivelse.') }));
      expect(readDescription(ID)).toBeUndefined();
    });

    test('placeholder with the hidden attribute → the box is read, whatever the placeholder says', () => {
      navigated(watchPage({ placeholder: HIDDEN }));
      expect(readDescription(ID)).toBe('Does Russia have a China problem?');
      navigated(watchPage({ placeholder: placeholder('No description has been added to this video.', 'hidden') }));
      expect(readDescription(ID)).toBe('Does Russia have a China problem?');
    });

    test('empty placeholder → the box is read', () => {
      navigated(watchPage({ placeholder: placeholder('  ') }));
      expect(readDescription(ID)).toBe('Does Russia have a China problem?');
    });

    // BAC-97 R-10: the meta path is checked too. Seen in Habib's archive 2026-12-31: videos
    // without a description, captured after the R-1 fix, still had the previous video's text.
    const freshHead = (text: string) =>
      `<meta property="og:url" content="https://www.youtube.com/watch?v=${ID}"><meta name="description" content="${text}">`;

    test('og:url updated but the old meta description left, placeholder shown → none', () => {
      page(`/watch?v=${ID}`, watchPage({ snippet: 'The first video', placeholder: SHOWN }), freshHead('The first video'));
      document.title = `${TITLE} - YouTube`;
      expect(readDescription(ID)).toBeUndefined();
    });

    test("direct load of a video without a description: YouTube's site text in the meta tag → none", () => {
      page(`/watch?v=${ID}`, watchPage({ snippet: '', placeholder: SHOWN }), freshHead('Enjoy the videos and music you love.'));
      document.title = `${TITLE} - YouTube`;
      expect(readDescription(ID)).toBeUndefined();
    });

    test('meta description used when the placeholder is hidden', () => {
      page(`/watch?v=${ID}`, watchPage({ placeholder: HIDDEN }), freshHead('Meta text'));
      document.title = `${TITLE} - YouTube`;
      expect(readDescription(ID)).toBe('Meta text');
    });

    test('a placeholder of another video (video-id differs) does not hide the meta description', () => {
      page(`/watch?v=${ID}`, watchPage({ videoId: OLD, placeholder: SHOWN }), freshHead('Meta text'));
      document.title = `${TITLE} - YouTube`;
      expect(readDescription(ID)).toBe('Meta text');
    });

    test('the next video with a description gets its own text', () => {
      navigated(watchPage({ snippet: 'The first video', placeholder: SHOWN }));
      expect(readDescription(ID)).toBeUndefined();
      navigated(watchPage({ snippet: 'The third video', placeholder: HIDDEN }));
      expect(readDescription(ID)).toBe('The third video');
    });
  });

  test('Shorts with stale meta tags → none, even with a watch page still in the DOM', () => {
    page(`/shorts/${ID}`, watchPage(), staleHead);
    document.title = `(8) ${TITLE} - YouTube`;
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
