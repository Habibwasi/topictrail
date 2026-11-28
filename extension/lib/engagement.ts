// EngagementDetector (class diagram v3): the BAC-7 watch-ratio rule for videos and the
// dwell-and-scroll rule for web pages. Plain TypeScript, no DOM or browser API (BAC-8 R-16).
import type { CaptureFields, EngagementEventInput } from './types';
import { PROVISIONAL_RULE } from './webpage/engagementProbe';

export const WATCH_RATIO_RULE = 'watch-ratio-v1';

/** A step in playback position larger than this is a seek, not watching (BAC-7 R-1). */
export const MAX_STEP_SECONDS = 2;

/** One observation of the player. */
export interface PlaybackReading {
  /** Playback position in seconds (`video.currentTime`). */
  position: number;
  playing: boolean;
  visible: boolean;
  adShowing: boolean;
}

export interface EngagementSettings {
  /** `engagementThreshold`: minimum watch ratio, 0 to 1. */
  threshold: number;
  /** `continuationTimeSec`: minimum watched seconds (capped at the video length). */
  continuationTimeSec: number;
}

/**
 * Adds up the seconds actually watched (BAC-8 R-5): only while playing, visible and
 * ad-free, and only steps between 0 and 2 s, so seeks and ad clocks never count.
 * The step that ends in a pause (or the end of the video) counts too, as long as the
 * tab is still visible and no ad shows: it was played up to that point.
 */
export class WatchTracker {
  private last: PlaybackReading | null = null;
  private watched = 0;

  get watchedSeconds(): number {
    return this.watched;
  }

  observe(reading: PlaybackReading): void {
    const prev = this.last;
    this.last = reading;
    if (!prev || !counts(prev) || !(counts(reading) || stoppedInView(reading))) return;
    const step = reading.position - prev.position;
    if (step > 0 && step <= MAX_STEP_SECONDS) this.watched += step;
  }
}

function inView(r: PlaybackReading): boolean {
  return r.visible && !r.adShowing && Number.isFinite(r.position);
}

function counts(r: PlaybackReading): boolean {
  return r.playing && inView(r);
}

/** Paused or ended, but still visible and ad-free: the step leading here was watched. */
function stoppedInView(r: PlaybackReading): boolean {
  return !r.playing && inView(r);
}

function validDuration(duration: number): boolean {
  return Number.isFinite(duration) && duration > 0;
}

/** min(1, watched ÷ duration); 0 for a duration that isn't a finite number above 0 (R-6, R-8). */
export function ratio(watchedSeconds: number, durationSeconds: number): number {
  if (!validDuration(durationSeconds) || !(watchedSeconds > 0)) return 0;
  return Math.min(1, watchedSeconds / durationSeconds);
}

/** `isEngaged(secondsWatched, length)` in the class diagram (R-7, R-8). */
export function isEngaged(watchedSeconds: number, durationSeconds: number, settings: EngagementSettings): boolean {
  if (!validDuration(durationSeconds)) return false;
  const gate = Math.min(Math.max(settings.continuationTimeSec, 0), durationSeconds);
  return ratio(watchedSeconds, durationSeconds) >= settings.threshold && watchedSeconds >= gate;
}

export interface VideoCapture {
  videoId: string;
  sourceUrl: string;
  title: string;
  description?: string;
  watchedSeconds: number;
  durationSeconds: number;
  threshold: number;
  at: Date;
}

/** The queued item for a qualifying YouTube video (R-10). */
export function buildVideoItem(c: VideoCapture): CaptureFields {
  const occurredAt = c.at.toISOString();
  const event: EngagementEventInput = {
    occurredAt,
    metric: 'WATCH_RATIO',
    observedValue: ratio(c.watchedSeconds, c.durationSeconds),
    thresholdValue: c.threshold,
    ruleVersion: WATCH_RATIO_RULE,
    watchedSeconds: c.watchedSeconds,
    videoDurationSeconds: c.durationSeconds,
  };
  return {
    platform: 'YOUTUBE',
    platformItemId: c.videoId,
    sourceUrl: c.sourceUrl,
    title: c.title,
    ...(c.description ? { description: c.description } : {}),
    contentType: 'VIDEO',
    capturedAt: occurredAt,
    events: [event],
  };
}

// ---- Web pages (BAC-49) ----

/** BAC-7 R-8 rule (`web-dwell-scroll-v2` since BAC-78), taken from the probe so there is one source (R-7, R-18). */
export const WEB_DWELL_SCROLL_RULE: Readonly<{ version: string; minimumDwellSeconds: number; minimumScrollDepth: number }> =
  Object.freeze({
    version: PROVISIONAL_RULE.version,
    minimumDwellSeconds: PROVISIONAL_RULE.minimumDwellSeconds,
    minimumScrollDepth: PROVISIONAL_RULE.minimumScrollDepth,
  });

/** At least 30 s of active dwell and 25 % scroll depth (R-7, R-18). */
export function isArticleEngaged(activeDwellSeconds: number, scrollDepthRatio: number): boolean {
  return (
    Number.isFinite(activeDwellSeconds) &&
    Number.isFinite(scrollDepthRatio) &&
    scrollDepthRatio <= 1 &&
    activeDwellSeconds >= WEB_DWELL_SCROLL_RULE.minimumDwellSeconds &&
    scrollDepthRatio >= WEB_DWELL_SCROLL_RULE.minimumScrollDepth
  );
}

export interface ArticleCapture {
  sourceUrl: string;
  title: string;
  description?: string;
  activeDwellSeconds: number;
  scrollDepthRatio: number;
  at: Date;
}

/** The queued item for a qualifying web page: `DWELL` and `SCROLL_DEPTH` (R-12). */
export function buildArticleItem(c: ArticleCapture): CaptureFields {
  const occurredAt = c.at.toISOString();
  const ruleVersion = WEB_DWELL_SCROLL_RULE.version;
  return {
    platform: 'WEB',
    sourceUrl: c.sourceUrl,
    title: c.title,
    ...(c.description ? { description: c.description } : {}),
    contentType: 'ARTICLE',
    capturedAt: occurredAt,
    events: [
      {
        occurredAt,
        metric: 'DWELL',
        observedValue: c.activeDwellSeconds,
        thresholdValue: WEB_DWELL_SCROLL_RULE.minimumDwellSeconds,
        ruleVersion,
        activeDwellSeconds: c.activeDwellSeconds,
      },
      {
        occurredAt,
        metric: 'SCROLL_DEPTH',
        observedValue: c.scrollDepthRatio,
        thresholdValue: WEB_DWELL_SCROLL_RULE.minimumScrollDepth,
        ruleVersion,
        scrollDepthRatio: c.scrollDepthRatio,
      },
    ],
  };
}
