// ContentCaptureScript (class diagram v3): measures one YouTube video at a time and sends
// it to the background once it qualifies. Talks only to the extension's own background
// and stores nothing (BAC-8 R-18). The page is reached through `PageReader` so this can be
// tested without YouTube.
import type { CaptureCheckResponse, CaptureRequest } from './captureHandler';
import { youtubeWatchUrl } from './urlRules';
import { buildVideoItem, type EngagementSettings, isEngaged, WatchTracker } from './engagement';

export interface PageReader {
  url(): string;
  videoId(): string | null;
  video(): HTMLVideoElement | null;
  visible(): boolean;
  isAdShowing(video: HTMLVideoElement): boolean;
  isLive(video: HTMLVideoElement): boolean;
  title(): string | null;
  description(videoId: string): string | undefined;
}

export type Send = (request: CaptureRequest) => Promise<unknown>;
/** Development builds pass a console logger; production passes nothing. */
export type Log = (message: string, data?: unknown) => void;

/**
 * A live stream's length grows while it plays (YouTube reports the rewindable part, which
 * is finite); a normal video's length is fixed. One increase outside ads marks the video
 * live (R-8). The jump from an ad's length to the video's is not counted: the length is
 * only compared between two readings without an ad.
 */

/** While capture is not allowed, a playing video asks again at most this often (R-3). */
export const RECHECK_MS = 5000;

interface Session {
  videoId: string;
  settings: EngagementSettings;
  tracker: WatchTracker;
  done: boolean;
  /** Development log: last 10-second step of watched time that was reported. */
  loggedStep: number;
  loggedLive: boolean;
  /** Length at the previous reading without an ad; null after an ad or before loading (R-8). */
  lastDuration: number | null;
  live: boolean;
  /** Watched seconds when the length last changed. */
  stableSince: number;
}

export class ContentCaptureScript {
  private session: Session | null = null;
  /** Bumped on every page change so a late `capture-check` answer for an old page is ignored. */
  private generation = 0;
  private checking = false;
  private lastCheckAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly page: PageReader,
    private readonly send: Send,
    private readonly now: () => Date = () => new Date(),
    private readonly log: Log = () => {},
  ) {}

  /** Call on start and after every in-page navigation (R-3, R-4, R-9). */
  async onPageChange(): Promise<void> {
    const videoId = this.page.videoId();
    // YouTube rewrites the URL of the same video (e.g. drops `&pp=`): keep measuring it.
    if (videoId && this.session?.videoId === videoId) return;
    const generation = ++this.generation;
    this.session = null; // an unqualified earlier video is dropped (R-9)
    if (!videoId) return;
    await this.check(generation, videoId);
  }

  /**
   * Asks the background whether this video may be observed (R-3). Asked again while the
   * video plays, so turning tracking on (or consenting) after the page opened still works.
   */
  private async check(generation: number, videoId: string): Promise<void> {
    this.checking = true;
    this.lastCheckAt = this.now().getTime();
    let answer: CaptureCheckResponse | null = null;
    try {
      answer = (await this.send({ type: 'capture-check', url: this.page.url() })) as CaptureCheckResponse | null;
    } catch (error) {
      this.log('background unavailable', error);
      return; // extension reloaded or background unavailable: observe nothing
    } finally {
      this.checking = false;
    }
    if (generation !== this.generation) return;
    if (!answer?.allowed) {
      this.log(`not tracking ${videoId}: ${answer?.allowed === false ? answer.reason : 'no answer'}`);
      return;
    }
    this.log(`tracking ${videoId} (threshold ${answer.threshold}, at least ${answer.continuationTimeSec} s)`);
    this.session = {
      videoId,
      settings: { threshold: answer.threshold, continuationTimeSec: answer.continuationTimeSec },
      tracker: new WatchTracker(),
      done: false,
      loggedStep: 0,
      loggedLive: false,
      lastDuration: null,
      live: false,
      stableSince: 0,
    };
    this.onPlayerEvent();
  }

  /** No session yet: ask again if a video is playing and the last answer is old enough. */
  private maybeRecheck(): void {
    const videoId = this.page.videoId();
    const video = this.page.video();
    if (!videoId || !video || video.paused || this.checking) return;
    if (this.now().getTime() - this.lastCheckAt < RECHECK_MS) return;
    void this.check(++this.generation, videoId);
  }

  /** Call on player events (`timeupdate`, `play`, `pause`, `seeking`) and `visibilitychange`. */
  onPlayerEvent(): void {
    const s = this.session;
    if (!s) {
      this.maybeRecheck();
      return;
    }
    if (s.done) return;
    if (this.page.videoId() !== s.videoId) {
      this.session = null; // the page moved on before the navigation callback ran (R-13)
      return;
    }
    const video = this.page.video();
    if (!video) return;
    const adShowing = this.page.isAdShowing(video);
    s.tracker.observe({
      position: video.currentTime,
      playing: !video.paused && !video.ended,
      visible: this.page.visible(),
      adShowing,
    });
    if (adShowing || !Number.isFinite(video.duration) || video.duration <= 0) {
      s.lastDuration = null; // the next length is not compared with an ad's
    } else {
      if (s.lastDuration !== null && Math.abs(video.duration - s.lastDuration) > 0.5) {
        if (video.duration > s.lastDuration) s.live = true;
        s.stableSince = s.tracker.watchedSeconds;
      }
      s.lastDuration = video.duration;
    }
    const live = this.page.isLive(video) || s.live;
    if (live && !s.loggedLive) {
      s.loggedLive = true;
      this.log(`${s.videoId} looks like a live stream (duration ${video.duration}); never captured`);
    }
    const step = Math.floor(s.tracker.watchedSeconds / 10);
    if (step > s.loggedStep) {
      s.loggedStep = step;
      const need = Math.max(s.settings.threshold * video.duration, Math.min(s.settings.continuationTimeSec, video.duration));
      this.log(`${s.videoId}: watched ${s.tracker.watchedSeconds.toFixed(1)} s of ${video.duration.toFixed(0)} s, needs ${need.toFixed(1)} s`);
    }
    // During an ad, `video.duration` is the ad's length, so only decide outside ads.
    if (adShowing || live) return;
    const duration = video.duration;
    // No decision until the length has been stable for the minimum watching time, so a live
    // stream shows its first new segment before it could qualify (R-8).
    if (s.tracker.watchedSeconds - s.stableSince < Math.min(s.settings.continuationTimeSec, duration)) return;
    if (!isEngaged(s.tracker.watchedSeconds, duration, s.settings)) return;
    s.done = true; // at most once per visit (R-10)
    const title = this.page.title();
    if (!title) {
      this.log(`no title found for ${s.videoId}; not captured`);
      return; // R-11
    }
    const item = buildVideoItem({
      videoId: s.videoId,
      sourceUrl: youtubeWatchUrl(s.videoId),
      title,
      description: this.page.description(s.videoId),
      watchedSeconds: s.tracker.watchedSeconds,
      durationSeconds: duration,
      threshold: s.settings.threshold,
      at: this.now(),
    });
    this.log(`qualified ${s.videoId}: watched ${s.tracker.watchedSeconds.toFixed(1)} s of ${duration.toFixed(0)} s, "${title}"`);
    this.send({ type: 'capture-video', item }).then(
      (answer) => this.log(`background answer: ${JSON.stringify(answer)}`),
      (error) => this.log('send failed', error),
    );
  }
}
