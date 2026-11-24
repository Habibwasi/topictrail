// ContentCaptureScript for web pages (class diagram v3; BAC-49). Asks the background first,
// measures each page instance with the BAC-9 probe, follows in-page navigation and sends one
// item per normalized URL once the page qualifies. Talks only to the extension's background
// and stores nothing (R-22). The page, the probe, the clock and messaging are passed in, so
// this runs in unit tests without a browser.
import type { ArticleCheckResponse, CaptureRequest, CaptureSaveResponse } from './captureHandler';
import { buildArticleItem, WEB_DWELL_SCROLL_RULE } from './engagement';
import type { CaptureFields } from './types';
import { articleSourceUrl, isArticleUrlAllowed } from './urlRules';
import type { EngagementSnapshot } from './webpage/engagementProbe';
import type { ReadOptions } from './webpage/page';

/** What the script may read from the page (R-16); `lib/webpage/page.ts` implements it. */
export interface ArticlePage {
  url(): string;
  visible(): boolean;
  title(options: ReadOptions): string | null;
  description(options: ReadOptions): string | undefined;
  canonical(): string | null;
}

export interface ProbeHandle {
  /** Removes the listeners and releases the in-memory scroll samples (R-8). */
  stop(): void;
}

/** Starts the BAC-9 probe on the page; `onTick` runs on its 1 s timer (R-9). */
export type StartProbe = (onSnapshot: (snapshot: EngagementSnapshot) => void, onTick: () => void) => ProbeHandle;

export type Send = (request: CaptureRequest) => Promise<unknown>;
/** Development builds pass a console logger; production passes nothing. Never given a title, description or URL (R-23). */
export type Log = (message: string, data?: unknown) => void;

/** Re-asking the background and retrying a failed send wait at least this long (R-4, R-11). */
export const RECHECK_MS = 5000;

/** Development log: a progress line at most this often, and at once when counting starts or stops (R-23). */
export const PROGRESS_LOG_MS = 5000;

/** One page instance: from load or an in-page navigation to a new normalized URL (R-9). */
interface Instance {
  /** Normalized URL of `location`, or null when the page may not be captured. */
  key: string | null;
  probe: ProbeHandle | null;
  checking: boolean;
  uid: string;
  epoch: number;
  /** Built once on qualifying; a retry sends the same values (R-11). */
  item: CaptureFields | null;
  sending: boolean;
  retryAt: number;
  /** Nothing more happens for this instance. */
  ended: boolean;
  /** Development log only: when the last progress line was written and the state it showed. */
  progressAt: number;
  progressState: string;
}

export class ArticleCaptureScript {
  private current: Instance | null = null;
  /** True after the first in-page navigation: meta tags may describe the first page (R-13 to R-15). */
  private navigated = false;
  private stopped = false;
  /** Normalized URLs sent, or decided not to send, in this page load (R-10, Decision 3). */
  private readonly done = new Set<string>();
  private lastCheckAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly page: ArticlePage,
    private readonly startProbe: StartProbe,
    private readonly send: Send,
    private readonly now: () => Date = () => new Date(),
    private readonly log: Log = () => {},
  ) {}

  /** Call once when the content script starts. */
  start(): Promise<void> {
    return this.begin(this.currentKey());
  }

  /** Call on `popstate`, `hashchange` and the probe's tick: a new normalized URL is a new instance (R-9). */
  onUrlMaybeChanged(): void {
    const inst = this.current;
    if (this.stopped || !inst) return;
    const key = this.currentKey();
    if (key === inst.key) return; // same page, or only the query or fragment changed
    this.navigated = true;
    this.end(inst); // its measurement is dropped
    void this.begin(key);
  }

  /** Call on trusted user input. Without a running probe, checks the URL and asks again (R-4). */
  onInput(): void {
    const inst = this.current;
    if (this.stopped || !inst || inst.probe) return; // a running probe's tick follows the URL
    this.onUrlMaybeChanged();
    if (this.current !== inst || inst.ended || inst.checking || !inst.key || this.done.has(inst.key)) return;
    if (!this.page.visible() || this.now().getTime() - this.lastCheckAt < RECHECK_MS) return;
    void this.check(inst);
  }

  /** Call when the content script is invalidated (extension reloaded or removed). */
  stop(): void {
    this.stopped = true;
    if (this.current) this.end(this.current);
    this.current = null;
  }

  /** The content-side URL check only saves work; the background decides (R-1). */
  private currentKey(): string | null {
    const url = this.page.url();
    return isArticleUrlAllowed(url, [], []) ? articleSourceUrl(url, null) : null;
  }

  private begin(key: string | null): Promise<void> {
    const inst: Instance = {
      key,
      probe: null,
      checking: false,
      uid: '',
      epoch: 0,
      item: null,
      sending: false,
      retryAt: Number.NEGATIVE_INFINITY,
      ended: false,
      progressAt: Number.NEGATIVE_INFINITY,
      progressState: '',
    };
    this.current = inst;
    if (!key || this.done.has(key)) return Promise.resolve();
    return this.check(inst);
  }

  /** Asks the background whether this page may be observed (R-4). */
  private async check(inst: Instance): Promise<void> {
    inst.checking = true;
    this.lastCheckAt = this.now().getTime();
    let answer: ArticleCheckResponse | null;
    try {
      answer = (await this.send({ type: 'capture-check', url: this.page.url(), contentType: 'ARTICLE' })) as ArticleCheckResponse | null;
    } catch (error) {
      this.log('background unavailable', error);
      return;
    } finally {
      inst.checking = false;
    }
    if (inst !== this.current || inst.ended || this.stopped) return; // the user moved on meanwhile
    if (!answer?.allowed) {
      this.log(`not observing this page: ${answer?.allowed === false ? answer.reason : 'no answer'}`);
      return;
    }
    inst.uid = answer.uid;
    inst.epoch = answer.epoch;
    this.log('observing this page');
    const probe = this.startProbe(
      (snapshot) => this.onSnapshot(inst, snapshot),
      () => this.onUrlMaybeChanged(),
    );
    if (inst.ended) probe.stop();
    else inst.probe = probe;
  }

  private onSnapshot(inst: Instance, snapshot: EngagementSnapshot): void {
    if (inst === this.current && !inst.ended && !inst.item) this.logProgress(inst, snapshot);
    if (inst !== this.current || inst.ended || inst.sending || !snapshot.qualified) return; // R-7
    if (this.now().getTime() < inst.retryAt) return;
    if (!inst.item) {
      // The URL may have changed since the last tick: never give this measurement to another page.
      if (this.currentKey() !== inst.key) {
        this.onUrlMaybeChanged();
        return;
      }
      const item = this.buildItem(snapshot);
      if (!item) {
        this.done.add(inst.key!);
        this.end(inst);
        return;
      }
      inst.item = item;
      this.log(
        `qualified: ${snapshot.activeDwellSeconds.toFixed(0)} s active, ${((snapshot.scrollDepthRatio ?? 0) * 100).toFixed(0)} % scrolled`,
      );
    }
    inst.sending = true;
    this.send({ type: 'capture-article', item: inst.item, uid: inst.uid, epoch: inst.epoch }).then(
      (raw) => this.onAnswer(inst, raw),
      (error) => {
        this.log('send failed', error);
        this.retryLater(inst);
      },
    );
  }

  /**
   * Development log only: active time and scroll depth against the rule, and whether time is
   * counting. Numbers and state only, never the title, description or URL (R-23).
   */
  private logProgress(inst: Instance, snapshot: EngagementSnapshot): void {
    const state = !snapshot.visible
      ? 'paused (tab hidden or window not focused)'
      : snapshot.idle
        ? 'paused (no input in the last 30 s)'
        : 'counting';
    const at = this.now().getTime();
    if (state === inst.progressState && at - inst.progressAt < PROGRESS_LOG_MS) return;
    inst.progressState = state;
    inst.progressAt = at;
    const depth = snapshot.scrollDepthRatio === null ? '–' : `${Math.round(snapshot.scrollDepthRatio * 100)} %`;
    this.log(
      `progress: ${Math.floor(snapshot.activeDwellSeconds)} s of ${WEB_DWELL_SCROLL_RULE.minimumDwellSeconds} s active, ` +
        `${depth} of ${WEB_DWELL_SCROLL_RULE.minimumScrollDepth * 100} % scrolled — ${state}`,
    );
  }

  /** The item for the page as it is now (R-12 to R-15), or null when it can't be captured. */
  private buildItem(snapshot: EngagementSnapshot): CaptureFields | null {
    const afterNavigation = this.navigated;
    const title = this.page.title({ afterNavigation });
    if (!title) {
      this.log('no title found; not captured');
      return null;
    }
    const sourceUrl = articleSourceUrl(this.page.url(), afterNavigation ? null : this.page.canonical());
    if (!sourceUrl) {
      this.log('URL too long; not captured');
      return null;
    }
    return buildArticleItem({
      sourceUrl,
      title,
      description: this.page.description({ afterNavigation }),
      activeDwellSeconds: snapshot.activeDwellSeconds,
      scrollDepthRatio: Math.min(1, snapshot.scrollDepthRatio ?? 0),
      at: this.now(),
    });
  }

  private onAnswer(inst: Instance, raw: unknown): void {
    inst.sending = false;
    this.log(`background answer: ${JSON.stringify(raw ?? null)}`);
    const answer = raw as CaptureSaveResponse | null | undefined;
    if (typeof answer?.saved !== 'boolean') {
      this.retryLater(inst); // no usable answer: the save may not have happened
    } else if (answer.stale) {
      // Account or permissions changed while reading: drop the measurement, ask again from zero (R-11, Decision 4).
      this.end(inst);
      if (inst === this.current && !this.stopped) void this.begin(inst.key);
    } else {
      // Saved, or refused by the background: either way this URL is done for this page load.
      this.done.add(inst.key!);
      this.end(inst);
    }
  }

  private retryLater(inst: Instance): void {
    inst.sending = false;
    inst.retryAt = this.now().getTime() + RECHECK_MS;
  }

  private end(inst: Instance): void {
    inst.ended = true;
    inst.probe?.stop();
    inst.probe = null;
  }
}
