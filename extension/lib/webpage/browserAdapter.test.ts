import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeCurrentPage, SCROLL_ATTRIBUTION_MS } from './browserAdapter';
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
