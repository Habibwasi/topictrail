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
  version: 'bac7-provisional-v1',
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
   * Depth is measured against the largest scrollable range seen, so a later
   * document shrink cannot inflate it. A page that fits in the window counts
   * as fully scrolled (BAC-7 R-7); an unmeasured page stays null.
   */
  recordScroll(scrollY: number, viewportHeight: number, scrollHeight: number, at: number): EngagementSnapshot {
    this.advance(at);
    if (![scrollY, viewportHeight, scrollHeight].every(Number.isFinite)) return this.snapshot();

    this.scrollMeasured = true;
    const currentY = Math.max(0, scrollY);
    this.maxScrollableHeight = Math.max(this.maxScrollableHeight, Math.max(0, scrollHeight - viewportHeight));
    if (this.maxScrollableHeight > 0 && (this.lastScrollY === null || currentY > this.lastScrollY)) {
      const depth = Math.min(1, Math.max(0, currentY / this.maxScrollableHeight));
      this.deepestScrollRatio = this.deepestScrollRatio === null
        ? depth
        : Math.max(this.deepestScrollRatio, depth);
    }
    this.lastScrollY = currentY;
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

  private snapshot(): EngagementSnapshot {
    const idle = this.lastActivityAt === null ||
      this.lastSampleAt > this.lastActivityAt + this.rule.idleAfterSeconds * 1000;
    const scrollDepthRatio = !this.scrollMeasured
      ? null
      : this.maxScrollableHeight === 0 ? 1 : this.deepestScrollRatio;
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
