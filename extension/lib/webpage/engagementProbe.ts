/**
 * Isolated BAC-9 engagement probe. This module has no storage, network, or
 * capture integration. Callers supply timestamps so its rules stay testable.
 */

export interface EngagementRule {
  version: string;
  minimumDwellSeconds: number;
  minimumScrollDepth: number;
  idleAfterSeconds: number;
}

export const PROVISIONAL_RULE: Readonly<EngagementRule> = Object.freeze({
  // v2 (BAC-78): on pages with an <article> at the window centre, depth is measured within
  // that article. v1 measured the whole page; events stored under v1 keep that meaning.
  version: 'web-dwell-scroll-v2',
  minimumDwellSeconds: 30,
  minimumScrollDepth: 0.25,
  idleAfterSeconds: 30,
});

export interface EngagementSnapshot {
  activeDwellSeconds: number;
  scrollDepthRatio: number | null;
  visible: boolean;
  idle: boolean;
  qualified: boolean;
  ruleVersion: string;
}

/** One in-memory scroll-position sample for BAC-7 R-10. Never stored or uploaded. */
export interface ScrollSample {
  at: number;
  /** Current position divided by the largest scrollable range seen, 0 to 1. */
  positionRatio: number;
}

/** About ten minutes at one sample per second; older samples are dropped. */
export const MAX_SCROLL_SAMPLES = 600;
/** At most one sample per ~second, with some slack for timer drift. */
const SCROLL_SAMPLE_INTERVAL_MS = 900;

function validateRule(rule: EngagementRule): void {
  if (!rule.version.trim()) throw new Error('Rule version is required');
  if (!Number.isFinite(rule.minimumDwellSeconds) || rule.minimumDwellSeconds < 0) {
    throw new Error('Minimum dwell must be a non-negative number');
  }
  if (!Number.isFinite(rule.minimumScrollDepth) || rule.minimumScrollDepth < 0 || rule.minimumScrollDepth > 1) {
    throw new Error('Minimum scroll depth must be between 0 and 1');
  }
  if (!Number.isFinite(rule.idleAfterSeconds) || rule.idleAfterSeconds <= 0) {
    throw new Error('Idle cutoff must be a positive number');
  }
}

/** Tracks only ephemeral timing and maximum downward scroll progress. */
export class EngagementProbe {
  private visible = true;
  private activeDwellMs = 0;
  private lastSampleAt: number;
  private lastActivityAt: number | null = null;
  private lastScrollY: number | null = null;
  private deepestScrollRatio: number | null = null;
  private scrollMeasured = false;
  private maxScrollableHeight = 0;
  /**
   * After `resetScroll(true)`: the depth reported until the measured element has been scrolled
   * into (BAC-78 R-4). `undefined` when not holding.
   */
  private heldDepth: number | null | undefined = undefined;
  private readonly scrollSamples: ScrollSample[] = [];

  constructor(private readonly rule: EngagementRule = { ...PROVISIONAL_RULE }, startedAt = 0) {
    validateRule(rule);
    this.lastSampleAt = startedAt;
  }

  /** Call only for trusted, direct user input, never on page load. */
  recordActivity(at: number): EngagementSnapshot {
    this.advance(at);
    this.lastActivityAt = this.lastSampleAt;
    return this.snapshot();
  }

  setVisible(visible: boolean, at: number): EngagementSnapshot {
    this.advance(at);
    this.visible = visible;
    return this.snapshot();
  }

  /**
   * A scroll the user made. Depth is measured against the largest scrollable
   * range seen, so a later document shrink cannot inflate it. A page that fits
   * in the window counts as fully scrolled (BAC-7 R-7); an unmeasured page
   * stays null.
   */
  recordScroll(scrollY: number, viewportHeight: number, scrollHeight: number, at: number): EngagementSnapshot {
    return this.measure(scrollY, viewportHeight, scrollHeight, at, true);
  }

  /**
   * Page geometry without user input: the first measurement, the periodic
   * re-measurement and scrolls the browser or page made by itself (scroll
   * restoration, `scrollTo`). Updates the page height and position but never
   * raises the deepest point reached.
   */
  recordGeometry(scrollY: number, viewportHeight: number, scrollHeight: number, at: number): EngagementSnapshot {
    return this.measure(scrollY, viewportHeight, scrollHeight, at, false);
  }

  /**
   * Forgets the scroll measurement (depth, largest height, position, samples) but keeps the
   * dwell. Used when the measured thing changes from the whole page to an article (BAC-78 R-4).
   * With `holdDepth`, the depth reached so far is still reported until the new element has been
   * scrolled into: its top above the window top while the window centre is still inside it. An
   * element shorter than half the window, or already scrolled past, keeps the old depth.
   */
  resetScroll(holdDepth = false): void {
    this.heldDepth = holdDepth ? this.depth() : undefined;
    this.lastScrollY = null;
    this.deepestScrollRatio = null;
    this.scrollMeasured = false;
    this.maxScrollableHeight = 0;
    this.scrollSamples.length = 0;
  }

  /** Copies of the in-memory R-10 samples, oldest first. */
  scrollTrace(): ScrollSample[] {
    return this.scrollSamples.map((sample) => ({ ...sample }));
  }

  private measure(
    scrollY: number, viewportHeight: number, scrollHeight: number, at: number, byUser: boolean,
  ): EngagementSnapshot {
    this.advance(at);
    if (![scrollY, viewportHeight, scrollHeight].every(Number.isFinite)) return this.snapshot();

    this.scrollMeasured = true;
    const currentY = Math.max(0, scrollY);
    // Scrolled into: the top is above the window top and the centre still inside (BAC-78 R-4).
    if (this.heldDepth !== undefined && currentY > 0 && currentY <= scrollHeight - viewportHeight / 2) {
      this.heldDepth = undefined;
    }
    this.maxScrollableHeight = Math.max(this.maxScrollableHeight, Math.max(0, scrollHeight - viewportHeight));
    const position = this.maxScrollableHeight > 0 ? Math.min(1, currentY / this.maxScrollableHeight) : 1;
    if (byUser && this.maxScrollableHeight > 0 && (this.lastScrollY === null || currentY > this.lastScrollY)) {
      this.deepestScrollRatio = Math.max(this.deepestScrollRatio ?? 0, position);
    }
    this.lastScrollY = currentY;
    const previous = this.scrollSamples.at(-1);
    if (!previous || this.lastSampleAt - previous.at >= SCROLL_SAMPLE_INTERVAL_MS) {
      this.scrollSamples.push({ at: this.lastSampleAt, positionRatio: position });
      if (this.scrollSamples.length > MAX_SCROLL_SAMPLES) this.scrollSamples.shift();
    }
    return this.snapshot();
  }

  sample(at: number): EngagementSnapshot {
    this.advance(at);
    return this.snapshot();
  }

  private advance(at: number): void {
    if (!Number.isFinite(at)) return;
    const now = Math.max(this.lastSampleAt, at);
    if (this.visible && this.lastActivityAt !== null) {
      const activeFrom = Math.max(this.lastSampleAt, this.lastActivityAt);
      const activeUntil = Math.min(now, this.lastActivityAt + this.rule.idleAfterSeconds * 1000);
      this.activeDwellMs += Math.max(0, activeUntil - activeFrom);
    }
    this.lastSampleAt = now;
  }

  private depth(): number | null {
    if (this.heldDepth !== undefined) return this.heldDepth;
    if (!this.scrollMeasured) return null;
    return this.maxScrollableHeight === 0 ? 1 : this.deepestScrollRatio ?? 0;
  }

  private snapshot(): EngagementSnapshot {
    const idle = this.lastActivityAt === null ||
      this.lastSampleAt > this.lastActivityAt + this.rule.idleAfterSeconds * 1000;
    const scrollDepthRatio = this.depth();
    return {
      activeDwellSeconds: this.activeDwellMs / 1000,
      scrollDepthRatio,
      visible: this.visible,
      idle,
      qualified: this.activeDwellMs >= this.rule.minimumDwellSeconds * 1000 &&
        scrollDepthRatio !== null && scrollDepthRatio >= this.rule.minimumScrollDepth,
      ruleVersion: this.rule.version,
    };
  }
}
