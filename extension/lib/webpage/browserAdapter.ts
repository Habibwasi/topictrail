import { EngagementProbe, PROVISIONAL_RULE, type EngagementRule, type EngagementSnapshot, type ScrollSample } from './engagementProbe';

const POINTER_MOVE_THROTTLE_MS = 1_000;
/**
 * A scroll counts as the user's when it starts within this time after direct
 * input (or while a pointer is held, e.g. dragging the scrollbar). Long enough
 * to cover smooth scrolling and touch momentum.
 */
export const SCROLL_ATTRIBUTION_MS = 2_000;
const SAMPLE_INTERVAL_MS = 1_000;
const DIRECT_INPUT = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
const RELEASE = ['pointerup', 'pointercancel', 'touchend'] as const;

/**
 * What is being scrolled through: `[position, viewport height, height]`, or null when it
 * can't be measured (the probe then only keeps time). The page by default; an article's
 * element on pages that have one (BAC-78 R-6).
 */
export type Geometry = () => [number, number, number] | null;

export interface PageObservation {
  stop: () => void;
  /** In-memory BAC-7 R-10 scroll samples; never stored or uploaded. */
  scrollTrace: () => ScrollSample[];
  /** Stops listening and counting until `resume`, keeping the measurement (BAC-78 R-7). */
  pause: () => void;
  resume: () => void;
  /**
   * Measures `geometry` from now on, keeping the dwell. The page-mode depth is still reported
   * until the user has scrolled into the new element (BAC-78 R-4).
   */
  measure: (geometry: Geometry) => void;
}

/** The whole page: scroll position, window height and document height. */
export function pageGeometry(doc: Document, win: Window): Geometry {
  return () => {
    const scrollingElement = doc.scrollingElement;
    return scrollingElement ? [win.scrollY, win.innerHeight, scrollingElement.scrollHeight] : null;
  };
}

/** Connects the in-memory probe to one page without reading its text or URL. */
export function observeCurrentPage(
  onSnapshot: (snapshot: EngagementSnapshot) => void,
  rule: EngagementRule = { ...PROVISIONAL_RULE },
  doc: Document = document,
  win: Window = window,
  now: () => number = Date.now,
  /** Called on the existing 1 s timer, after the snapshot, e.g. to check the URL (BAC-49 R-9). */
  onTick?: () => void,
  initialGeometry?: Geometry,
): PageObservation {
  const probe = new EngagementProbe(rule, now());
  let geometry: Geometry = initialGeometry ?? pageGeometry(doc, win);

  const publish = (snapshot: EngagementSnapshot): void => onSnapshot(snapshot);
  // Browsers mark every scroll event as trusted, including scroll restoration
  // on reload and page scripts calling scrollTo, so isTrusted alone does not
  // show that the user scrolled. Scrolls are attributed to recent direct input.
  let lastDirectInputAt: number | null = null;
  let pointerHeld = false;
  const userCausedScroll = (t: number): boolean =>
    pointerHeld || (lastDirectInputAt !== null && t - lastDirectInputAt <= SCROLL_ATTRIBUTION_MS);

  const directInput = (event: Event): void => {
    if (!event.isTrusted) return;
    const t = now();
    lastDirectInputAt = t;
    if (event.type === 'pointerdown') pointerHeld = true;
    publish(probe.recordActivity(t));
  };
  const release = (event: Event): void => {
    if (!event.isTrusted) return;
    pointerHeld = false;
    lastDirectInputAt = now();
  };
  let lastPointerActivity = -POINTER_MOVE_THROTTLE_MS;
  const pointerActivity = (event: Event): void => {
    const t = now();
    if (!event.isTrusted || t - lastPointerActivity < POINTER_MOVE_THROTTLE_MS) return;
    lastPointerActivity = t;
    publish(probe.recordActivity(t));
  };
  const scroll = (): void => {
    const g = geometry();
    if (!g) return;
    const t = now();
    if (userCausedScroll(t)) {
      probe.recordActivity(t);
      publish(probe.recordScroll(...g, t));
    } else {
      publish(probe.recordGeometry(...g, t));
    }
  };
  const engaged = (): boolean => doc.visibilityState === 'visible' && doc.hasFocus();
  const engagement = (): void => publish(probe.setVisible(engaged(), now()));
  /** Measures once without crediting depth: a fitting page counts as fully scrolled (BAC-7 R-7). */
  const remeasure = (): void => {
    const g = geometry();
    if (g) publish(probe.recordGeometry(...g, now()));
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  const attach = (): void => {
    for (const type of DIRECT_INPUT) doc.addEventListener(type, directInput, { passive: true });
    for (const type of RELEASE) doc.addEventListener(type, release, { passive: true });
    doc.addEventListener('pointermove', pointerActivity, { passive: true });
    win.addEventListener('scroll', scroll, { passive: true });
    doc.addEventListener('visibilitychange', engagement);
    win.addEventListener('focus', engagement);
    win.addEventListener('blur', engagement);
    // Re-measure every second: pages grow after load (images, lazy content)
    // without firing scroll events, and BAC-7 R-10 samples the position ~1/s.
    timer = setInterval(() => {
      const t = now();
      const g = geometry();
      publish(g ? probe.recordGeometry(...g, t) : probe.sample(t));
      onTick?.();
    }, SAMPLE_INTERVAL_MS);
  };
  const detach = (): void => {
    for (const type of DIRECT_INPUT) doc.removeEventListener(type, directInput);
    for (const type of RELEASE) doc.removeEventListener(type, release);
    doc.removeEventListener('pointermove', pointerActivity);
    win.removeEventListener('scroll', scroll);
    doc.removeEventListener('visibilitychange', engagement);
    win.removeEventListener('focus', engagement);
    win.removeEventListener('blur', engagement);
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  attach();
  if (!engaged()) probe.setVisible(false, now());
  // The position at start (e.g. restored after a reload) is not credited as depth the user reached.
  remeasure();

  let state: 'running' | 'paused' | 'stopped' = 'running';
  const stop = (): void => {
    if (state === 'running') detach();
    state = 'stopped';
  };
  const pause = (): void => {
    if (state !== 'running') return;
    // Counted up to now, then nothing: a paused measurement behaves like a hidden tab.
    probe.setVisible(false, now());
    detach();
    pointerHeld = false;
    state = 'paused';
  };
  const resume = (): void => {
    if (state !== 'paused') return;
    state = 'running';
    attach();
    publish(probe.setVisible(engaged(), now()));
    remeasure();
  };
  const measure = (next: Geometry): void => {
    if (state === 'stopped') return;
    geometry = next;
    probe.resetScroll(true);
    remeasure();
  };
  return { stop, scrollTrace: () => probe.scrollTrace(), pause, resume, measure };
}
