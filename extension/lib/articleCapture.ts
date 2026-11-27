// ContentCaptureScript for web pages (class diagram v3; BAC-49, BAC-78). Asks the background
// first, measures what the user reads with the BAC-9 probe, follows in-page navigation and sends
// one item per normalized URL once it qualifies. On pages that show several articles one below
// the other (infinite scroll), each `<article>` is measured on its own (BAC-78). Talks only to
// the extension's background and stores nothing (R-22). The page, the probe, the clock and
// messaging are passed in, so this runs in unit tests without a browser.
import type { ArticleCheckResponse, CaptureRequest, CaptureSaveResponse } from './captureHandler';
import { buildArticleItem, WEB_DWELL_SCROLL_RULE } from './engagement';
import type { CaptureFields } from './types';
import { articleSourceUrl, isArticleUrlAllowed } from './urlRules';
import type { EngagementSnapshot } from './webpage/engagementProbe';
import type { ReadOptions } from './webpage/page';

/** What the script may read from the page (R-16, BAC-78 R-17); `lib/webpage/page.ts` implements it. */
export interface ArticlePage {
  url(): string;
  visible(): boolean;
  title(options: ReadOptions): string | null;
  description(options: ReadOptions): string | undefined;
  canonical(): string | null;
  /** `history.length`: grows on `pushState`, not on `replaceState` (BAC-78 R-10). Absent: every URL change is a navigation. */
  historyLength?(): number;
  /**
   * Key of the current history entry: kept by `replaceState`, changed by `pushState`, back and
   * forward (BAC-78 R-10). Preferred over `historyLength` when the browser has one.
   */
  historyEntryKey?(): string | null;
  /** The outermost `<article>` at the window centre, as an opaque key (BAC-78 R-1). Absent: page mode only. */
  readingElement?(): object | null;
  /** Whether an element from `readingElement` is still in the document (BAC-78 R-4). Absent: assumed so. */
  inDocument?(element: object): boolean;
}

export interface ProbeHandle {
  /** Removes the listeners and releases the in-memory scroll samples (R-8). */
  stop(): void;
  /** Stops counting until `resume`, keeping the measurement (BAC-78 R-5, R-7). */
  pause(): void;
  resume(): void;
  /** Measures `element` from now on instead of the page, keeping the dwell (BAC-78 R-4). */
  measure(element: object): void;
}

/**
 * Starts the BAC-9 probe; `onTick` runs on its 1 s timer (R-9). `element` null measures the
 * whole page, otherwise that article (BAC-78 R-6).
 */
export type StartProbe = (
  onSnapshot: (snapshot: EngagementSnapshot) => void,
  onTick: () => void,
  element: object | null,
) => ProbeHandle;

export type Send = (request: CaptureRequest) => Promise<unknown>;
/** Development builds pass a console logger; production passes nothing. Never given a title, description or URL (R-23). */
export type Log = (message: string, data?: unknown) => void;

/** Re-asking the background and retrying a failed send wait at least this long (R-4, R-11). */
export const RECHECK_MS = 5000;

/** Development log: a progress line at most this often, and at once when counting starts or stops (R-23). */
export const PROGRESS_LOG_MS = 5000;

/** The reading element is looked up at most this often on scroll (BAC-78 R-2). */
export const READING_LOOKUP_MS = 250;

/** Measurements kept per page load; the one current longest ago goes first (BAC-78 R-16). */
export const MAX_READERS = 20;

/**
 * One segment of the page load: from load or a navigation (R-9, BAC-78 R-11) until the next.
 * The background is asked once per segment; its answer covers every article measured in it.
 */
interface Segment {
  /** Normalized URL when the segment started, or null when the page may not be captured. */
  key: string | null;
  checking: boolean;
  uid: string;
  epoch: number;
  /** Nothing more happens for this segment. */
  ended: boolean;
  readers: Reader[];
  current: Reader | null;
  /** True once the site rewrote its URL with an article at the centre (BAC-78 R-4); before, page mode. */
  articleMode: boolean;
  /** Page mode: the first article seen at the centre, adopted when article mode starts (BAC-78 R-4). */
  firstArticle: WeakRef<object> | null;
  /**
   * After a stale answer only: the URL and title each article had in the segment before, so the
   * new measurements can't take a neighbour's URL (BAC-78 R-13).
   */
  claims: WeakMap<object, { url: string; title: string | null }>;
  claimed: Set<string>;
}

/** One measurement: the whole page (page mode) or one article (article mode, BAC-78 R-3, R-4). */
interface Reader {
  /** The `<article>` measured, or null in page mode. Held weakly: the site may remove it (BAC-78 R-16). */
  element: WeakRef<object> | null;
  /** Number shown in development logs ("article 3"), never a URL or title (BAC-78 R-18). */
  index: number;
  probe: ProbeHandle | null;
  /**
   * The normalized URL this measurement belongs to: the first URL seen while it was current that
   * no other measurement of the segment has taken, and the `document.title` shown with it (BAC-78 R-13).
   * Null until one is free: nothing is sent before.
   */
  url: string | null;
  title: string | null;
  /** When it was last current; the oldest goes first when there are too many (BAC-78 R-16). */
  currentAt: number;
  /** Built once on qualifying; a retry sends the same values (R-11). */
  item: CaptureFields | null;
  /** Normalized URL the item was built for; marked done after a final answer (R-10). */
  doneKey: string | null;
  sending: boolean;
  retryAt: number;
  ended: boolean;
  /** Development log only: when the last progress line was written and the state it showed. */
  progressAt: number;
  progressState: string;
}

export class ArticleCaptureScript {
  private current: Segment | null = null;
  /** True after the first in-page URL change: meta tags may describe the first page (R-13 to R-15). */
  private navigated = false;
  private stopped = false;
  /** Normalized URLs sent, or decided not to send, in this page load (R-10, Decision 3). */
  private readonly done = new Set<string>();
  private lastCheckAt = Number.NEGATIVE_INFINITY;
  /** Normalized URL the page was loaded with: only it may use the meta tags (BAC-78 R-14). */
  private loadKey: string | null = null;
  /** Normalized URL at the last check, to notice changes. */
  private lastKey: string | null = null;
  private lastHistoryLength: number | undefined;
  private lastEntryKey: string | null = null;
  private popPending = false;
  private lastLookupAt = Number.NEGATIVE_INFINITY;
  private readerCount = 0;

  constructor(
    private readonly page: ArticlePage,
    private readonly startProbe: StartProbe,
    private readonly send: Send,
    private readonly now: () => Date = () => new Date(),
    private readonly log: Log = () => {},
  ) {}

  /** Call once when the content script starts. */
  start(): Promise<void> {
    this.loadKey = this.currentKey();
    this.lastHistoryLength = this.page.historyLength?.();
    this.lastEntryKey = this.page.historyEntryKey?.() ?? null;
    return this.begin(this.loadKey);
  }

  /** Call on `popstate`: always a navigation, never the site's own URL rewrite (BAC-78 R-10). */
  onPopState(): void {
    this.popPending = true;
    this.onUrlMaybeChanged();
  }

  /**
   * Call on `hashchange` and the probe's tick. A new normalized URL is a navigation (new
   * segment) when the history entry changed (`pushState`, back, forward) or `popstate` fired;
   * otherwise it is the site rewriting its URL (`replaceState`). A rewrite with an article at the
   * centre starts or continues article mode and only changes which URL the current article is
   * read under (R-9, BAC-78 R-4, R-10 to R-12).
   */
  onUrlMaybeChanged(): void {
    const seg = this.current;
    if (this.stopped || !seg) return;
    const key = this.currentKey();
    const entry = this.page.historyEntryKey?.() ?? null;
    const length = this.page.historyLength?.();
    // The entry key catches a pushState after going back, which leaves history.length unchanged.
    const moved =
      entry !== null && this.lastEntryKey !== null
        ? entry !== this.lastEntryKey
        : length === undefined || this.lastHistoryLength === undefined || length > this.lastHistoryLength;
    const popped = this.popPending;
    this.lastEntryKey = entry;
    this.lastHistoryLength = length;
    this.popPending = false;
    if (key === this.lastKey) return; // same page, or only the query or fragment changed
    this.lastKey = key;
    if (!popped && !moved && this.onRewrite(seg)) return;
    this.navigated = true;
    this.end(seg); // every measurement of the segment is dropped
    void this.begin(key);
  }

  /**
   * The site rewrote its URL. With an article at the centre this is an infinite-scroll page:
   * the measurement continues in article mode (BAC-78 R-4, R-12) and this returns true. Without
   * one it is a new page as in BAC-49 R-9, and this returns false.
   */
  private onRewrite(seg: Segment): boolean {
    const cur = seg.current;
    if (!cur || seg.ended) return false;
    if (!seg.articleMode) {
      // The first article noted, unless the site removed it: then the one at the centre now (R-4).
      const element = this.noted(seg) ?? this.page.readingElement?.() ?? null;
      if (!element) return false;
      seg.articleMode = true;
      this.adopt(cur, element); // the article the page was loaded with keeps the load URL
      this.onReadingMaybeChanged(); // the next article may already be at the centre (late switch)
    }
    this.log('URL rewritten by the page; still the same article');
    if (seg.current) this.noteUrl(seg, seg.current);
    return true;
  }

  /** Call on scroll: the article at the window centre may have changed (BAC-78 R-2). */
  onScroll(): void {
    const at = this.now().getTime();
    if (at - this.lastLookupAt < READING_LOOKUP_MS) return;
    this.lastLookupAt = at;
    this.onReadingMaybeChanged();
  }

  /** Call on trusted user input. Without a running probe, checks the URL and asks again (R-4). */
  onInput(): void {
    const seg = this.current;
    if (this.stopped || !seg || seg.current?.probe) return; // a running probe's tick follows the URL
    this.onUrlMaybeChanged();
    if (this.current !== seg || seg.ended) return;
    if (seg.current) {
      this.onReadingMaybeChanged(); // allowed, but this article is finished: another may be in view
      return;
    }
    if (seg.checking || !seg.key || this.done.has(seg.key)) return;
    if (!this.page.visible() || this.now().getTime() - this.lastCheckAt < RECHECK_MS) return;
    void this.check(seg);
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

  /**
   * Starts a segment. `from` is the segment a stale answer ended: its article mode and the URL
   * each article had carry over, so a late URL switch can't give one article another's URL.
   */
  private begin(key: string | null, from?: Segment): Promise<void> {
    const seg: Segment = {
      key,
      checking: false,
      uid: '',
      epoch: 0,
      ended: false,
      readers: [],
      current: null,
      articleMode: from?.articleMode ?? false,
      firstArticle: null,
      claims: new WeakMap(),
      claimed: new Set(),
    };
    for (const r of seg.articleMode ? (from?.readers ?? []) : []) {
      if (!r.url) continue;
      seg.claimed.add(r.url);
      const el = r.element?.deref();
      if (el) seg.claims.set(el, { url: r.url, title: r.title });
    }
    this.current = seg;
    this.lastKey = key;
    if (!key || (this.done.has(key) && !seg.articleMode)) return Promise.resolve();
    return this.check(seg);
  }

  /** Asks the background whether this page may be observed (R-4). */
  private async check(seg: Segment): Promise<void> {
    seg.checking = true;
    this.lastCheckAt = this.now().getTime();
    let answer: ArticleCheckResponse | null;
    try {
      answer = (await this.send({ type: 'capture-check', url: this.page.url(), contentType: 'ARTICLE' })) as ArticleCheckResponse | null;
    } catch (error) {
      this.log('background unavailable', error);
      return;
    } finally {
      seg.checking = false;
    }
    if (seg !== this.current || seg.ended || this.stopped) return; // the user moved on meanwhile
    if (!answer?.allowed) {
      this.log(`not observing this page: ${answer?.allowed === false ? answer.reason : 'no answer'}`);
      return;
    }
    seg.uid = answer.uid;
    seg.epoch = answer.epoch;
    this.log('observing this page');
    // Page mode until the site rewrites its URL with an article at the centre (BAC-78 R-3, R-4).
    const element = seg.articleMode ? (this.page.readingElement?.() ?? null) : null;
    seg.current = this.newReader(seg, element);
    this.onReadingMaybeChanged();
  }

  private newReader(seg: Segment, element: object | null): Reader {
    if (seg.readers.length >= MAX_READERS) {
      const oldest = seg.readers
        .filter((r) => r !== seg.current)
        .reduce<Reader | null>((a, r) => (!a || r.currentAt < a.currentAt ? r : a), null);
      if (oldest) {
        this.endReader(oldest);
        seg.readers.splice(seg.readers.indexOf(oldest), 1);
      }
    }
    const reader: Reader = {
      element: element ? new WeakRef(element) : null,
      index: ++this.readerCount,
      probe: null,
      url: null,
      title: null,
      currentAt: this.now().getTime(),
      item: null,
      doneKey: null,
      sending: false,
      retryAt: Number.NEGATIVE_INFINITY,
      ended: false,
      progressAt: Number.NEGATIVE_INFINITY,
      progressState: '',
    };
    seg.readers.push(reader);
    this.noteUrl(seg, reader);
    const probe = this.startProbe(
      (snapshot) => this.onSnapshot(seg, reader, snapshot),
      () => {
        this.onUrlMaybeChanged();
        this.onReadingMaybeChanged();
      },
      element,
    );
    if (reader.ended || seg.ended) probe.stop();
    else reader.probe = probe;
    return reader;
  }

  /**
   * Follows the article at the window centre (BAC-78 R-3 to R-5). In page mode it only notes the
   * first article seen, so a short card on a normal page never changes the measurement. In
   * article mode another article pauses the current measurement and resumes or starts that
   * article's own. No article at the centre changes nothing.
   */
  private onReadingMaybeChanged(): void {
    const seg = this.current;
    if (this.stopped || !seg || seg.ended || !seg.current) return;
    const element = this.page.readingElement?.() ?? null;
    if (!element) return;
    if (!seg.articleMode) {
      if (!this.noted(seg)) seg.firstArticle = new WeakRef(element);
      return;
    }
    const cur = seg.current;
    if (element === cur.element?.deref()) return;
    if (cur.element === null) {
      this.adopt(cur, element); // started after a stale answer with nothing at the centre
      this.noteUrl(seg, cur);
      return;
    }
    cur.probe?.pause();
    let next = seg.readers.find((r) => r.element?.deref() === element);
    if (next) {
      next.probe?.resume();
    } else {
      next = this.newReader(seg, element);
    }
    next.currentAt = this.now().getTime();
    seg.current = next;
    this.noteUrl(seg, next);
    this.log(`article ${next.index} current`);
  }

  /**
   * Gives the current measurement the URL the page shows now, if it has none and no other
   * measurement of the segment took it; keeps its title up to date while that URL is shown
   * (BAC-78 R-13). Sites switch the URL a little before or after the next article reaches the
   * centre: "first free URL" gets both right, "URL with the most time" and "URL on arrival" don't.
   */
  private noteUrl(seg: Segment, reader: Reader): void {
    const key = this.currentKey();
    if (!key) return;
    if (reader.url === null) {
      if (seg.articleMode && !reader.element) return; // waits for its article
      const el = reader.element?.deref();
      const claim = el ? seg.claims.get(el) : undefined;
      const url = claim?.url ?? key;
      if (!claim && seg.claimed.has(key)) return; // another article had this URL before a stale answer
      if (seg.readers.some((r) => r !== reader && r.url === url)) return;
      reader.url = url;
      if (claim) reader.title = claim.title;
      if (reader.element) this.log(`article ${reader.index}: URL noted`);
    }
    if (reader.url === key) reader.title = this.page.title({ afterNavigation: true });
  }

  /** The first article noted in page mode, if it is still in the document (BAC-78 R-4). */
  private noted(seg: Segment): object | null {
    const el = seg.firstArticle?.deref();
    return el && this.page.inDocument?.(el) !== false ? el : null;
  }

  /** The page-mode measurement becomes the measurement of `element` and keeps its dwell (BAC-78 R-4). */
  private adopt(reader: Reader, element: object): void {
    reader.element = new WeakRef(element);
    if (!reader.ended) reader.probe?.measure(element);
    this.log(`article mode: measuring article ${reader.index}`);
  }

  private onSnapshot(seg: Segment, reader: Reader, snapshot: EngagementSnapshot): void {
    if (seg !== this.current || seg.ended || reader.ended) return;
    if (reader === seg.current && !reader.item) this.logProgress(reader, snapshot);
    if (reader.sending || !snapshot.qualified) return; // R-7
    if (this.now().getTime() < reader.retryAt) return;
    if (!reader.item) {
      // The URL may have changed since the last tick: never give this measurement to another page.
      this.onUrlMaybeChanged();
      if (seg !== this.current || seg.ended) return;
      if (reader === seg.current) this.noteUrl(seg, reader);
      if (!reader.url) return; // no URL of its own yet: keep measuring (BAC-78 R-13)
      if (this.done.has(reader.url)) {
        this.endReader(reader); // already sent under this URL in this page load (BAC-78 R-15)
        return;
      }
      const item = this.buildItem(snapshot, reader.url, reader.title);
      if (!item) {
        this.done.add(reader.url);
        this.endReader(reader);
        return;
      }
      reader.item = item;
      reader.doneKey = reader.url;
      this.log(
        `qualified: ${snapshot.activeDwellSeconds.toFixed(0)} s active, ${((snapshot.scrollDepthRatio ?? 0) * 100).toFixed(0)} % scrolled`,
      );
    }
    reader.sending = true;
    this.send({ type: 'capture-article', item: reader.item, uid: seg.uid, epoch: seg.epoch }).then(
      (raw) => this.onAnswer(seg, reader, raw),
      (error) => {
        this.log('send failed', error);
        this.retryLater(reader);
      },
    );
  }

  /**
   * Development log only: active time and scroll depth against the rule, and whether time is
   * counting. Numbers and state only, never the title, description or URL (R-23).
   */
  private logProgress(reader: Reader, snapshot: EngagementSnapshot): void {
    const state = !snapshot.visible
      ? 'paused (tab hidden or window not focused)'
      : snapshot.idle
        ? 'paused (no input in the last 30 s)'
        : 'counting';
    const at = this.now().getTime();
    if (state === reader.progressState && at - reader.progressAt < PROGRESS_LOG_MS) return;
    reader.progressState = state;
    reader.progressAt = at;
    const depth = snapshot.scrollDepthRatio === null ? '–' : `${Math.round(snapshot.scrollDepthRatio * 100)} %`;
    const what = reader.element ? `article ${reader.index}: ` : '';
    this.log(
      `progress: ${what}${Math.floor(snapshot.activeDwellSeconds)} s of ${WEB_DWELL_SCROLL_RULE.minimumDwellSeconds} s active, ` +
        `${depth} of ${WEB_DWELL_SCROLL_RULE.minimumScrollDepth * 100} % scrolled — ${state}`,
    );
  }

  /**
   * The item for the measurement's URL (R-12 to R-15, BAC-78 R-13, R-14), or null when it can't be
   * captured. The meta tags describe the page as loaded, so only the load URL before any
   * navigation uses them; everything else gets the `document.title` noted with its URL.
   */
  private buildItem(snapshot: EngagementSnapshot, key: string, noted: string | null): CaptureFields | null {
    const asLoaded = !this.navigated && key === this.loadKey;
    const title = asLoaded ? this.page.title({ afterNavigation: false }) : noted;
    if (!title) {
      this.log('no title found; not captured');
      return null;
    }
    const sourceUrl = articleSourceUrl(key, asLoaded ? this.page.canonical() : null);
    if (!sourceUrl) {
      this.log('URL too long; not captured');
      return null;
    }
    return buildArticleItem({
      sourceUrl,
      title,
      description: asLoaded ? this.page.description({ afterNavigation: false }) : undefined,
      activeDwellSeconds: snapshot.activeDwellSeconds,
      scrollDepthRatio: Math.min(1, snapshot.scrollDepthRatio ?? 0),
      at: this.now(),
    });
  }

  private onAnswer(seg: Segment, reader: Reader, raw: unknown): void {
    reader.sending = false;
    this.log(`background answer: ${JSON.stringify(raw ?? null)}`);
    const answer = raw as CaptureSaveResponse | null | undefined;
    if (typeof answer?.saved !== 'boolean') {
      this.retryLater(reader); // no usable answer: the save may not have happened
    } else if (answer.stale) {
      // Account or permissions changed while reading: drop the measurements, ask again from zero (R-11, Decision 4).
      // A navigation since the last tick starts its own segment first, without carrying anything over (BAC-78 R-11).
      if (seg === this.current && !this.stopped) this.onUrlMaybeChanged();
      this.end(seg);
      if (seg === this.current && !this.stopped) void this.begin(this.currentKey(), seg);
    } else {
      // Saved, or refused by the background: either way this URL is done for this page load.
      if (reader.doneKey) this.done.add(reader.doneKey);
      this.endReader(reader);
    }
  }

  private retryLater(reader: Reader): void {
    reader.sending = false;
    reader.retryAt = this.now().getTime() + RECHECK_MS;
  }

  private endReader(reader: Reader): void {
    reader.ended = true;
    reader.probe?.stop();
    reader.probe = null;
  }

  private end(seg: Segment): void {
    seg.ended = true;
    for (const reader of seg.readers) this.endReader(reader);
  }
}
