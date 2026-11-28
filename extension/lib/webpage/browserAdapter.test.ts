import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Geometry, observeCurrentPage, SCROLL_ATTRIBUTION_MS } from './browserAdapter';
import type { EngagementSnapshot } from './engagementProbe';

/** A synthetic page: geometry and focus are plain values, events are fired by hand. */
function fakePage(scrollHeight: number) {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const target = {
    addEventListener: (type: string, fn: (event: Event) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: Event) => void) => listeners.get(type)?.delete(fn),
  };
  const page = {
    scrollingElement: { scrollHeight },
    visibilityState: 'visible' as DocumentVisibilityState,
    focused: true,
    scrollY: 0,
    innerHeight: 600,
  };
  const doc = {
    ...target,
    get scrollingElement() { return page.scrollingElement; },
    get visibilityState() { return page.visibilityState; },
    hasFocus: () => page.focused,
  } as unknown as Document;
  const win = {
    ...target,
    get scrollY() { return page.scrollY; },
    get innerHeight() { return page.innerHeight; },
  } as unknown as Window;
  const fire = (type: string, isTrusted = true) =>
    listeners.get(type)?.forEach((fn) => fn({ type, isTrusted } as Event));
  const listenerCount = () => [...listeners.values()].reduce((n, set) => n + set.size, 0);
  return { page, doc, win, fire, listenerCount };
}

describe('BAC-9 browser adapter', () => {
  let t: number;
  let snapshots: EngagementSnapshot[];
  const last = () => snapshots.at(-1)!;
  /** Moves the clock and the 1-second sampling timer forward together. */
  const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= Math.min(left, 1000)) {
      const step = Math.min(left, 1000);
      t += step;
      vi.advanceTimersByTime(step);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    t = 0;
    snapshots = [];
  });
  afterEach(() => vi.useRealTimers());

  const observe = (page: ReturnType<typeof fakePage>) =>
    observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t);

  it('does not credit a scroll the browser made by itself (scroll restoration)', () => {
    const page = fakePage(5_000);
    const { stop } = observe(page);
    advance(100);
    page.page.scrollY = 2_000; // restored on reload, no user input
    page.fire('scroll');
    advance(40_000);
    expect(last()).toMatchObject({ activeDwellSeconds: 0, scrollDepthRatio: 0, qualified: false });
    stop();
  });

  it('does not credit the position the page already had when observation started', () => {
    const page = fakePage(5_000);
    page.page.scrollY = 2_000;
    const { stop } = observe(page);
    expect(last().scrollDepthRatio).toBe(0);
    stop();
  });

  it('credits scrolls that follow direct input, and stops crediting after the attribution window', () => {
    const page = fakePage(4_600); // scrollable range 4000
    const { stop } = observe(page);
    page.fire('wheel');
    page.page.scrollY = 1_000;
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.25);

    advance(SCROLL_ATTRIBUTION_MS + 1);
    page.page.scrollY = 3_000; // e.g. an auto-scrolling page script
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.25);
    stop();
  });

  it('credits scrolls while a pointer is held (scrollbar drag)', () => {
    const page = fakePage(4_600);
    const { stop } = observe(page);
    page.fire('pointerdown');
    advance(5_000);
    page.page.scrollY = 2_000;
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.5);
    page.fire('pointerup');
    stop();
  });

  it('re-measures the page every second, so a page that grows after load is not "fully scrolled"', () => {
    const page = fakePage(500); // fits in the window when observation starts
    const { stop } = observe(page);
    expect(last().scrollDepthRatio).toBe(1);

    page.page.scrollingElement.scrollHeight = 5_000; // images load, no scroll event
    for (let i = 0; i < 31; i += 1) { page.fire('pointermove'); advance(1_000); }
    expect(last()).toMatchObject({ scrollDepthRatio: 0, qualified: false });
    expect(last().activeDwellSeconds).toBeGreaterThanOrEqual(30);
    stop();
  });

  it('qualifies a page that still fits in the window after 30 s of activity (BAC-7 R-7)', () => {
    const page = fakePage(500);
    const { stop } = observe(page);
    for (let i = 0; i < 31; i += 1) { page.fire('pointermove'); advance(1_000); }
    expect(last()).toMatchObject({ scrollDepthRatio: 1, qualified: true });
    stop();
  });

  it('counts no dwell while the window is unfocused or the tab hidden', () => {
    const page = fakePage(5_000);
    const { stop } = observe(page);
    page.fire('keydown');
    advance(5_000);
    page.page.focused = false;
    page.fire('blur');
    page.fire('keydown');
    advance(10_000);
    expect(last().activeDwellSeconds).toBe(5);
    page.page.focused = true;
    page.fire('focus');
    page.page.visibilityState = 'hidden';
    page.fire('visibilitychange');
    advance(10_000);
    expect(last().activeDwellSeconds).toBe(5);
    stop();
  });

  it('ignores untrusted events and throttles pointermove to one activity per second', () => {
    const page = fakePage(5_000);
    const { stop } = observe(page);
    page.fire('keydown', false);
    advance(5_000);
    expect(last().activeDwellSeconds).toBe(0);

    const before = snapshots.length;
    page.fire('pointermove');
    page.fire('pointermove');
    page.fire('pointermove');
    expect(snapshots.length - before).toBe(1);
    stop();
  });

  it('keeps about one scroll sample per second in memory (BAC-7 R-10) and removes every listener on stop', () => {
    const page = fakePage(4_600);
    const { stop, scrollTrace } = observe(page);
    page.fire('wheel');
    for (let i = 1; i <= 5; i += 1) {
      page.page.scrollY = i * 400;
      page.fire('scroll');
      page.fire('scroll'); // many scroll events per second add no extra samples
      advance(1_000);
    }
    const trace = scrollTrace();
    expect(trace.length).toBeGreaterThanOrEqual(5);
    expect(trace.length).toBeLessThanOrEqual(7);
    expect(trace.every((s) => s.positionRatio >= 0 && s.positionRatio <= 1)).toBe(true);

    stop();
    expect(page.listenerCount()).toBe(0);
    const count = snapshots.length;
    advance(5_000);
    expect(snapshots.length).toBe(count);
  });

  it('calls onTick once per 1 s timer tick and not after stop (BAC-49 R-9)', () => {
    const page = fakePage(5_000);
    let ticks = 0;
    const { stop } = observeCurrentPage(() => {}, undefined, page.doc, page.win, () => t, () => { ticks += 1; });
    expect(ticks).toBe(0);
    advance(3_000);
    expect(ticks).toBe(3);
    stop();
    advance(3_000);
    expect(ticks).toBe(3);
  });
});

describe('BAC-78: article geometry and pausing', () => {
  let t: number;
  let snapshots: EngagementSnapshot[];
  const last = () => snapshots.at(-1)!;
  const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= Math.min(left, 1000)) {
      const step = Math.min(left, 1000);
      t += step;
      vi.advanceTimersByTime(step);
    }
  };
  beforeEach(() => {
    vi.useFakeTimers();
    t = 0;
    snapshots = [];
  });
  afterEach(() => vi.useRealTimers());

  /** An article of `height` px whose top is at `top` px of the page; the window is 800 px. */
  const article = (page: ReturnType<typeof fakePage>, top: number, height: number): Geometry =>
    () => [Math.max(0, page.page.scrollY - top), page.page.innerHeight, height];

  it('measures depth within the article, not the page (R-6)', () => {
    const page = fakePage(20_000);
    page.page.innerHeight = 800;
    page.page.scrollY = 3_000;
    const { stop } = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t, undefined, article(page, 3_000, 4_000));
    expect(last().scrollDepthRatio).toBe(0); // starting halfway down the page is not depth
    page.fire('wheel');
    page.page.scrollY = 3_000 + 1_600;
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.5); // 1600 of 3200 scrollable px of the article
    page.page.scrollingElement.scrollHeight = 40_000; // more articles appended: no effect
    advance(1_000);
    expect(last().scrollDepthRatio).toBe(0.5);
    stop();
  });

  it('a restored or script-made scroll into the article adds no depth (R-6)', () => {
    const page = fakePage(20_000);
    page.page.innerHeight = 800;
    const { stop } = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t, undefined, article(page, 1_000, 4_000));
    advance(100);
    page.page.scrollY = 1_400; // restored on reload, no user input
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0);
    page.fire('wheel');
    page.page.scrollY = 1_800;
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.25); // 800 of 3200 scrollable px
    advance(SCROLL_ATTRIBUTION_MS + 1);
    page.page.scrollY = 4_000; // e.g. an auto-scrolling page script
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.25);
    stop();
  });

  it('an article no taller than the window counts as fully scrolled (R-6, BAC-7 R-7)', () => {
    const page = fakePage(20_000);
    page.page.innerHeight = 800;
    const { stop } = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t, undefined, article(page, 100, 718));
    expect(last().scrollDepthRatio).toBe(1);
    stop();
  });

  /** A page-mode probe on a 20 000 px page in an 800 px window, user-scrolled to `scrollY`. */
  const pageModeAt = (scrollY: number) => {
    const page = fakePage(20_000);
    page.page.innerHeight = 800;
    const o = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t);
    page.fire('wheel');
    page.page.scrollY = scrollY;
    page.fire('scroll');
    return { page, o };
  };

  it('N1: an adopted card shorter than half the window keeps the page-mode depth (R-4)', () => {
    const { page, o } = pageModeAt(1_920); // 10 % of the page
    advance(10_000);
    o.measure(article(page, 2_220, 300)); // the card holds the window centre (2320)
    expect(last().scrollDepthRatio).toBeCloseTo(0.1);
    page.fire('wheel');
    page.page.scrollY = 2_300; // its top above the window top, but the centre is below it
    page.fire('scroll');
    advance(30_000);
    expect(last().scrollDepthRatio).toBeCloseTo(0.1); // not 1
    expect(last().qualified).toBe(false);
    o.stop();
  });

  it('N1: an adopted article already scrolled past keeps the page-mode depth (R-4)', () => {
    const { page, o } = pageModeAt(5_000);
    o.measure(article(page, 1_000, 718)); // the first card noted, far above the window now
    advance(5_000);
    expect(last().scrollDepthRatio).toBeCloseTo(5_000 / 19_200);
    o.stop();
  });

  it('N1: an adopted article scrolled into gets its own depth at once (R-4, R-6)', () => {
    const { page, o } = pageModeAt(2_000);
    o.measure(article(page, 1_800, 718)); // top 200 px above the window, centre inside
    expect(last().scrollDepthRatio).toBe(1); // no taller than the window
    o.stop();
  });

  it('N1: a tall adopted article switches to its own depth once the user scrolls into it (R-4, R-6)', () => {
    const { page, o } = pageModeAt(2_000);
    o.measure(article(page, 2_100, 4_000)); // top still below the window top
    expect(last().scrollDepthRatio).toBeCloseTo(2_000 / 19_200);
    page.fire('wheel');
    page.page.scrollY = 2_100 + 1_600;
    page.fire('scroll');
    expect(last().scrollDepthRatio).toBe(0.5); // 1600 of 3200 scrollable px of the article
    o.stop();
  });

  it('measure() switches from the page to an article scrolled into: depth starts over, dwell is kept (R-4)', () => {
    const page = fakePage(20_000);
    page.page.innerHeight = 800;
    const o = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t);
    page.fire('wheel');
    page.page.scrollY = 5_000;
    page.fire('scroll');
    advance(10_000);
    const dwell = last().activeDwellSeconds;
    expect(dwell).toBeGreaterThan(0);
    o.measure(article(page, 4_000, 4_000));
    expect(last().scrollDepthRatio).toBe(0);
    expect(last().activeDwellSeconds).toBe(dwell);
    o.stop();
  });

  it('a paused probe counts nothing and listens to nothing; resume counts again (R-7)', () => {
    const page = fakePage(5_000);
    let ticks = 0;
    const o = observeCurrentPage((s) => snapshots.push(s), undefined, page.doc, page.win, () => t, () => { ticks += 1; });
    page.fire('keydown');
    advance(5_000);
    o.pause();
    expect(page.listenerCount()).toBe(0);
    const before = { dwell: last().activeDwellSeconds, ticks, count: snapshots.length };
    page.fire('keydown');
    page.page.scrollY = 3_000;
    page.fire('scroll');
    advance(60_000);
    expect(snapshots.length).toBe(before.count);
    expect(ticks).toBe(before.ticks);
    o.resume();
    expect(last().activeDwellSeconds).toBe(before.dwell); // the paused minute added nothing
    page.fire('keydown');
    advance(5_000);
    expect(last().activeDwellSeconds).toBe(before.dwell + 5);
    o.stop();
    expect(page.listenerCount()).toBe(0);
    o.resume(); // a stopped probe stays stopped
    expect(page.listenerCount()).toBe(0);
  });
});
