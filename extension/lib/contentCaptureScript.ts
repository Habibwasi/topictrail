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

interface Session {
  videoId: string;
  settings: EngagementSettings;
  tracker: WatchTracker;
  done: boolean;
}

export class ContentCaptureScript {
  private session: Session | null = null;
  /** Bumped on every page change so a late `capture-check` answer for an old page is ignored. */
  private generation = 0;

  constructor(
    private readonly page: PageReader,
    private readonly send: Send,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Call on start and after every in-page navigation (R-3, R-4, R-9). */
  async onPageChange(): Promise<void> {
    const generation = ++this.generation;
    this.session = null; // an unqualified earlier video is dropped (R-9)
    const videoId = this.page.videoId();
    if (!videoId) return;
    let answer: CaptureCheckResponse | null = null;
    try {
      answer = (await this.send({ type: 'capture-check', url: this.page.url() })) as CaptureCheckResponse | null;
    } catch {
      return; // extension reloaded or background unavailable: observe nothing
    }
    if (generation !== this.generation || !answer?.allowed) return;
    this.session = {
      videoId,
      settings: { threshold: answer.threshold, continuationTimeSec: answer.continuationTimeSec },
      tracker: new WatchTracker(),
      done: false,
    };
    this.onPlayerEvent();
  }

  /** Call on player events (`timeupdate`, `play`, `pause`, `seeking`) and `visibilitychange`. */
  onPlayerEvent(): void {
    const s = this.session;
    if (!s || s.done) return;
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
    // During an ad, `video.duration` is the ad's length, so only decide outside ads.
    if (adShowing || this.page.isLive(video)) return;
    const duration = video.duration;
    if (!isEngaged(s.tracker.watchedSeconds, duration, s.settings)) return;
    s.done = true; // at most once per visit (R-10)
    const title = this.page.title();
    if (!title) return; // R-11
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
    this.send({ type: 'capture-video', item }).catch(() => {});
  }
}
