// ContentCaptureScript (class diagram v3): measures one YouTube video at a time and sends
// it to the background once it qualifies. Talks only to the extension's own background
// and stores nothing (BAC-8 R-18). The page is reached through `PageReader` so this can be
// tested without YouTube.
import type { CaptureCheckResponse, CaptureRequest, CaptureSaveResponse } from './captureHandler';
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

/** While capture is not allowed, a playing video asks again at most this often (R-3). */
export const RECHECK_MS = 5000;

interface Session {
  videoId: string;
  settings: EngagementSettings;
  /** The account and permission state the background allowed this session in. */
  uid: string;
  epoch: number;
  tracker: WatchTracker;
  done: boolean;
  /** Development log: last 10-second step of watched time that was reported. */
  loggedStep: number;
  loggedLive: boolean;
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
      uid: answer.uid,
      epoch: answer.epoch,
      tracker: new WatchTracker(),
      done: false,
      loggedStep: 0,
      loggedLive: false,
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
    const live = this.page.isLive(video);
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
    this.send({ type: 'capture-video', item, uid: s.uid, epoch: s.epoch }).then(
      (answer) => {
        this.log(`background answer: ${JSON.stringify(answer)}`);
        // Account or permissions changed while watching: drop the session, ask again, count from zero.
        if ((answer as CaptureSaveResponse | null)?.stale && this.session === s) this.session = null;
      },
      (error) => {
        this.log('send failed', error);
        s.done = false; // the save did not happen: try again at the next player event
      },
    );
  }
}
