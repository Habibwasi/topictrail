import { describe, expect, test } from 'vitest';
import type { CaptureRequest } from './captureHandler';
import { ContentCaptureScript, type PageReader, RECHECK_MS } from './contentCaptureScript';

const A = 'dQw4w9WgXcQ';
const B = 'aaaaaaaaaaa';

/** A fake page whose state the test changes directly. */
function fakePage() {
  const video = { currentTime: 0, duration: 100, paused: false, ended: false } as { -readonly [K in keyof HTMLVideoElement]: HTMLVideoElement[K] };
  const state = { id: A as string | null, visible: true, ad: false, live: false, title: 'A video' as string | null };
  const reader: PageReader = {
    url: () => (state.id ? `https://www.youtube.com/watch?v=${state.id}` : 'https://www.youtube.com/'),
    videoId: () => state.id,
    video: () => video,
    visible: () => state.visible,
    isAdShowing: () => state.ad,
    isLive: () => state.live,
    title: () => state.title,
    description: () => undefined,
  };
  return { reader, video, state };
}

function setup(allowed = true, saveAnswer: (n: number) => unknown = () => ({ saved: true })) {
  const { reader, video, state } = fakePage();
  const sent: CaptureRequest[] = [];
  const send = async (r: CaptureRequest) => {
    sent.push(r);
    return r.type === 'capture-check'
      ? allowed
        ? { allowed: true, threshold: 0.1, continuationTimeSec: 5, uid: 'uid-a', epoch: sent.length }
        : { allowed: false, reason: 'TRACKING_PAUSED' }
      : saveAnswer(sent.filter((x) => x.type === 'capture-video').length);
  };
  let nowMs = Date.parse('2026-11-03T12:00:00Z');
  const script = new ContentCaptureScript(reader, send, () => new Date(nowMs));
  /** Moves the fake clock forward. */
  const advance = (ms: number) => {
    nowMs += ms;
  };
  /** Plays from the current position to `to` in 0.25 s steps. */
  const playTo = (to: number) => {
    for (let p = video.currentTime; p <= to + 1e-9; p += 0.25) {
      video.currentTime = p;
      script.onPlayerEvent();
    }
  };
  const captures = () => sent.filter((r) => r.type === 'capture-video');
  return { script, video, state, sent, playTo, captures, advance };
}

describe('ContentCaptureScript', () => {
  test('sends the account and epoch it was allowed under', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.playTo(10.25);
    expect(t.captures()[0]).toMatchObject({ uid: 'uid-a', epoch: 1 });
  });

  test('a stale answer drops the session: watching on does not carry the old measurement over', async () => {
    const t = setup(true, () => ({ saved: false, stale: true }));
    await t.script.onPageChange();
    t.playTo(10.25);
    await Promise.resolve();
    t.playTo(60); // the fake clock never reaches RECHECK_MS, so no new session starts
    expect(t.captures()).toHaveLength(1);
  });

  test('a failed send is retried after RECHECK_MS, not at every player event', async () => {
    let calls = 0;
    const t = setup(true, () => {
      if (++calls === 1) throw new Error('worker restarting');
      return { saved: true };
    });
    await t.script.onPageChange();
    t.playTo(10.25);
    await Promise.resolve();
    await Promise.resolve();
    t.playTo(12); // still within RECHECK_MS: no new attempt
    expect(t.captures()).toHaveLength(1);
    t.advance(RECHECK_MS);
    t.playTo(12.25);
    expect(t.captures()).toHaveLength(2);
    await Promise.resolve();
    await Promise.resolve();
    t.advance(RECHECK_MS);
    t.playTo(20); // saved: nothing more
    expect(t.captures()).toHaveLength(2);
  });

  test('no usable answer counts as a failed send and is retried later', async () => {
    const t = setup(true, (n) => (n === 1 ? undefined : { saved: true }));
    await t.script.onPageChange();
    t.playTo(10.25);
    await Promise.resolve();
    t.advance(RECHECK_MS);
    t.playTo(10.5);
    expect(t.captures()).toHaveLength(2);
  });

  test('a refused save ({ saved: false }) is not sent again on this visit', async () => {
    const t = setup(true, () => ({ saved: false }));
    await t.script.onPageChange();
    t.playTo(10.25);
    await Promise.resolve();
    t.advance(RECHECK_MS);
    t.playTo(60);
    expect(t.captures()).toHaveLength(1);
  });

  test('a short video paused just after the 5 s mark qualifies (final step counts)', async () => {
    const t = setup();
    t.video.duration = 6;
    await t.script.onPageChange();
    t.playTo(4.75);
    expect(t.captures()).toHaveLength(0);
    t.video.currentTime = 5;
    t.video.paused = true; // `pause` fires before the next `timeupdate`
    t.script.onPlayerEvent();
    expect(t.captures()).toHaveLength(1);
  });

  test('sends one capture when the video first qualifies (R-10)', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.playTo(9.75);
    expect(t.captures()).toHaveLength(0);
    t.playTo(30);
    expect(t.captures()).toHaveLength(1);
    const item = (t.captures()[0] as Extract<CaptureRequest, { type: 'capture-video' }>).item;
    expect(item).toMatchObject({ platformItemId: A, sourceUrl: `https://www.youtube.com/watch?v=${A}`, title: 'A video' });
    expect(item.events[0]!.watchedSeconds).toBeCloseTo(10);
  });

  test('observes nothing when capture is not allowed (R-3)', async () => {
    const t = setup(false);
    await t.script.onPageChange();
    t.playTo(100);
    expect(t.captures()).toHaveLength(0);
  });

  test('observes nothing on pages without a video (R-4)', async () => {
    const t = setup();
    t.state.id = null;
    await t.script.onPageChange();
    expect(t.sent).toHaveLength(0);
  });

  test('moving to another video drops the unfinished one (R-9)', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.playTo(8);
    t.state.id = B;
    await t.script.onPageChange();
    t.video.currentTime = 0;
    t.playTo(9);
    expect(t.captures()).toHaveLength(0);
    t.playTo(10.25);
    expect(t.captures()).toHaveLength(1);
    expect((t.captures()[0] as Extract<CaptureRequest, { type: 'capture-video' }>).item.platformItemId).toBe(B);
  });

  test('a rewritten URL of the same video keeps the measurement', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.playTo(8);
    await t.script.onPageChange(); // e.g. YouTube dropped `&pp=` from the URL
    t.playTo(10.25);
    expect(t.captures()).toHaveLength(1);
    expect(t.sent.filter((r) => r.type === 'capture-check')).toHaveLength(1);
  });

  test('a page change seen before the navigation callback stops the old session (R-13)', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.playTo(8);
    t.state.id = B;
    t.playTo(50);
    expect(t.captures()).toHaveLength(0);
  });

  test('no decision during an ad or for a live stream (R-8)', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.state.live = true;
    t.playTo(50);
    expect(t.captures()).toHaveLength(0);
  });

  test('a 25 s Short still qualifies after 5 s (R-7)', async () => {
    const t = setup();
    t.video.duration = 25;
    await t.script.onPageChange();
    t.playTo(5.25);
    expect(t.captures()).toHaveLength(1);
  });

  test('hidden time does not count (R-5)', async () => {
    const t = setup();
    await t.script.onPageChange();
    t.state.visible = false;
    t.playTo(60);
    expect(t.captures()).toHaveLength(0);
  });

  test('no title means no capture (R-11)', async () => {
    const t = setup();
    t.state.title = null;
    await t.script.onPageChange();
    t.playTo(30);
    expect(t.captures()).toHaveLength(0);
  });

  test('tracking turned on after the page opened: a playing video asks again (R-3)', async () => {
    const { reader, video } = fakePage();
    let allowed = false;
    let clock = 0;
    const sent: CaptureRequest[] = [];
    const send = async (r: CaptureRequest) => {
      sent.push(r);
      return r.type === 'capture-check'
        ? allowed
          ? { allowed: true, threshold: 0.1, continuationTimeSec: 5 }
          : { allowed: false, reason: 'TRACKING_PAUSED' }
        : { saved: true };
    };
    const script = new ContentCaptureScript(reader, send, () => new Date(clock));
    await script.onPageChange();
    const checks = () => sent.filter((r) => r.type === 'capture-check').length;
    expect(checks()).toBe(1);

    allowed = true; // the user switches tracking on in the popup
    clock = RECHECK_MS - 1;
    script.onPlayerEvent();
    expect(checks()).toBe(1); // not yet: at most one question per RECHECK_MS

    clock = RECHECK_MS;
    (video as { paused: boolean }).paused = true;
    script.onPlayerEvent();
    expect(checks()).toBe(1); // a paused video doesn't ask

    (video as { paused: boolean }).paused = false;
    script.onPlayerEvent();
    expect(checks()).toBe(2);
    await Promise.resolve();
    await Promise.resolve();
    for (let p = 0; p <= 30; p += 0.25) {
      video.currentTime = p;
      script.onPlayerEvent();
    }
    expect(sent.filter((r) => r.type === 'capture-video')).toHaveLength(1);
    expect(checks()).toBe(2); // once tracking, no more questions
  });

  test('a background that is gone means nothing is observed', async () => {
    const { reader } = fakePage();
    const script = new ContentCaptureScript(reader, () => Promise.reject(new Error('Extension context invalidated')));
    await expect(script.onPageChange()).resolves.toBeUndefined();
  });
});
