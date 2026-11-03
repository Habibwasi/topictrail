import { describe, expect, test } from 'vitest';
import type { CaptureRequest } from './captureHandler';
import { ContentCaptureScript, type PageReader } from './contentCaptureScript';

const A = 'dQw4w9WgXcQ';
const B = 'aaaaaaaaaaa';

/** A fake page whose state the test changes directly. */
function fakePage() {
  const video = { currentTime: 0, duration: 100, paused: false, ended: false } as HTMLVideoElement;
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

function setup(allowed = true) {
  const { reader, video, state } = fakePage();
  const sent: CaptureRequest[] = [];
  const send = async (r: CaptureRequest) => {
    sent.push(r);
    return r.type === 'capture-check'
      ? allowed
        ? { allowed: true, threshold: 0.1, continuationTimeSec: 5 }
        : { allowed: false }
      : { saved: true };
  };
  const script = new ContentCaptureScript(reader, send, () => new Date('2026-11-03T12:00:00Z'));
  /** Plays from the current position to `to` in 0.25 s steps. */
  const playTo = (to: number) => {
    for (let p = video.currentTime; p <= to + 1e-9; p += 0.25) {
      video.currentTime = p;
      script.onPlayerEvent();
    }
  };
  const captures = () => sent.filter((r) => r.type === 'capture-video');
  return { script, video, state, sent, playTo, captures };
}

describe('ContentCaptureScript', () => {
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

  test('a background that is gone means nothing is observed', async () => {
    const { reader } = fakePage();
    const script = new ContentCaptureScript(reader, () => Promise.reject(new Error('Extension context invalidated')));
    await expect(script.onPageChange()).resolves.toBeUndefined();
  });
});
