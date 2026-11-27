import { describe, expect, test } from 'vitest';
import { type ArticlePage, ArticleCaptureScript, MAX_READERS, PROGRESS_LOG_MS, READING_LOOKUP_MS, RECHECK_MS, type StartProbe } from './articleCapture';
import type { CaptureRequest } from './captureHandler';
import type { EngagementSnapshot } from './webpage/engagementProbe';

const A = 'https://docs.example.com/guide/a';
const B = 'https://docs.example.com/guide/b';
const TITLE = 'Secret title';
const DESCRIPTION = 'Secret description';

function snapshot(activeDwellSeconds: number, scrollDepthRatio: number): EngagementSnapshot {
  const qualified = activeDwellSeconds >= 30 && scrollDepthRatio >= 0.25;
  return { activeDwellSeconds, scrollDepthRatio, visible: true, idle: false, qualified, ruleVersion: 'web-dwell-scroll-v2' };
}

interface FakeProbe {
  emit: (s: EngagementSnapshot) => void;
  tick: () => void;
  stopped: boolean;
  paused: boolean;
  /** The article measured, or null for the whole page (BAC-78 R-6). */
  element: object | null;
  /** Stands in for the probe's in-memory scroll trace (R-8). */
  samples: number[];
}

type CheckAnswer = unknown | (() => unknown);
type SaveAnswer = (n: number) => unknown;

function setup({
  url = `${A}?utm=1#top`,
  allowed = true as CheckAnswer,
  save = (() => ({ saved: true })) as SaveAnswer,
  canonical = null as string | null,
} = {}) {
  const state = {
    url,
    visible: true,
    ogTitle: TITLE as string | null,
    docTitle: 'Document title' as string | null,
    description: DESCRIPTION as string | undefined,
    canonical,
    /** `history.length`: grows only on a pushState navigation (BAC-78 R-10). */
    history: 1,
    /** Navigation API entry key: same on replaceState, new on pushState/back/forward; null: no API (BAC-78 R-10). */
    entry: null as string | null,
    /** The <article> at the window centre (BAC-78 R-1); null: page mode. */
    reading: null as object | null,
    /** Articles the site removed from the document (BAC-78 R-4). */
    removed: new Set<object>(),
  };
  const page: ArticlePage = {
    url: () => state.url,
    visible: () => state.visible,
    title: ({ afterNavigation }) => (afterNavigation ? state.docTitle : (state.ogTitle ?? state.docTitle)),
    description: ({ afterNavigation }) => (afterNavigation ? undefined : state.description),
    canonical: () => state.canonical,
    historyLength: () => state.history,
    historyEntryKey: () => state.entry,
    readingElement: () => state.reading,
    inDocument: (el) => !state.removed.has(el),
  };
  const probes: FakeProbe[] = [];
  const startProbe: StartProbe = (onSnapshot, onTick, element) => {
    const p: FakeProbe = { emit: onSnapshot, tick: onTick, stopped: false, paused: false, element, samples: [0.1, 0.2, 0.3] };
    probes.push(p);
    return {
      stop: () => {
        p.stopped = true;
        p.samples = [];
      },
      pause: () => {
        p.paused = true;
      },
      resume: () => {
        p.paused = false;
      },
      measure: (el) => {
        p.element = el;
      },
    };
  };
  const sent: CaptureRequest[] = [];
  const send = async (r: CaptureRequest) => {
    sent.push(r);
    if (r.type === 'capture-check') {
      const a = typeof allowed === 'function' ? (allowed as () => unknown)() : allowed;
      return a === true ? { allowed: true, uid: 'uid-a', epoch: sent.length } : a === false ? { allowed: false, reason: 'TRACKING_PAUSED' } : a;
    }
    return save(sent.filter((x) => x.type === 'capture-article').length);
  };
  let nowMs = Date.parse('2026-11-23T12:00:00Z');
  const logs: string[] = [];
  const script = new ArticleCaptureScript(page, startProbe, send, () => new Date(nowMs), (message, data) =>
    logs.push(`${message} ${JSON.stringify(data ?? '')}`),
  );
  const advance = (ms: number) => {
    nowMs += ms;
  };
  const probe = () => probes[probes.length - 1]!;
  const checks = () => sent.filter((r) => r.type === 'capture-check');
  const articles = () => sent.filter((r): r is Extract<CaptureRequest, { type: 'capture-article' }> => r.type === 'capture-article');
  /** Lets pending promise callbacks run. */
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  /** In-page navigation to `to`, noticed on the probe's tick (or popstate/hashchange). */
  const navigate = async (to: string) => {
    state.url = to;
    script.onUrlMaybeChanged();
    await flush();
  };
  return { script, state, sent, probes, probe, checks, articles, advance, flush, navigate, logs, nowMs: () => nowMs };
}

describe('ArticleCaptureScript: asking first (R-4)', () => {
  test('not allowed → no probe; asked again on input while visible, no sooner than 5 s', async () => {
    let allow = false;
    const t = setup({ allowed: () => allow });
    await t.script.start();
    expect(t.probes).toHaveLength(0);
    expect(t.checks()).toEqual([{ type: 'capture-check', url: `${A}?utm=1#top`, contentType: 'ARTICLE' }]);
    allow = true;
    t.advance(RECHECK_MS - 1);
    t.script.onInput();
    await t.flush();
    expect(t.checks()).toHaveLength(1);
    t.advance(1);
    t.state.visible = false;
    t.script.onInput();
    await t.flush();
    expect(t.checks()).toHaveLength(1);
    t.state.visible = true;
    t.script.onInput();
    await t.flush();
    expect(t.checks()).toHaveLength(2);
    expect(t.probes).toHaveLength(1);
  });

  test.each([
    'chrome://settings/',
    'https://www.google.com/search?q=private+words',
    'https://music.youtube.com/watch?v=x',
    'https://example.com/login',
  ])('the content-side URL check stops %s without asking', async (url) => {
    const t = setup({ url });
    await t.script.start();
    expect(t.sent).toEqual([]);
    expect(t.probes).toHaveLength(0);
  });

  test('a late check answer for a page the user already left is ignored', async () => {
    let url = A;
    const pending: Array<(v: unknown) => void> = [];
    const started: string[] = [];
    const script = new ArticleCaptureScript(
      { url: () => url, visible: () => true, title: () => TITLE, description: () => undefined, canonical: () => null },
      () => {
        started.push(url);
        return { stop: () => {}, pause: () => {}, resume: () => {}, measure: () => {} };
      },
      (r) => (r.type === 'capture-check' ? new Promise((res) => pending.push(res)) : Promise.resolve({ saved: true })),
      () => new Date(),
    );
    const first = script.start();
    url = B;
    script.onUrlMaybeChanged();
    pending[0]!({ allowed: true, uid: 'u', epoch: 1 }); // the answer for A arrives after leaving A
    await first;
    expect(started).toEqual([]);
    pending[1]!({ allowed: true, uid: 'u', epoch: 2 });
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual([B]);
  });
});

describe('ArticleCaptureScript: qualifying and sending (R-7, R-8, R-10, R-12)', () => {
  test('nothing before qualifying; one capture-article on the first qualified snapshot, nothing after', async () => {
    const t = setup();
    await t.script.start();
    t.probe().emit(snapshot(10, 0.5));
    t.probe().emit(snapshot(31, 0.2));
    expect(t.articles()).toHaveLength(0);
    t.probe().emit(snapshot(31, 0.4));
    t.probe().emit(snapshot(32, 0.5));
    await t.flush();
    t.probe().emit(snapshot(40, 0.6));
    expect(t.articles()).toHaveLength(1);
    const msg = t.articles()[0]!;
    expect(msg).toMatchObject({ uid: 'uid-a', epoch: 1 });
    expect(msg.item).toMatchObject({
      platform: 'WEB',
      contentType: 'ARTICLE',
      sourceUrl: A,
      title: TITLE,
      description: DESCRIPTION,
      capturedAt: '2026-11-23T12:00:00.000Z',
    });
    expect(msg.item).not.toHaveProperty('platformItemId');
    expect(msg.item.events).toEqual([
      expect.objectContaining({ metric: 'DWELL', observedValue: 31, thresholdValue: 30, activeDwellSeconds: 31 }),
      expect.objectContaining({ metric: 'SCROLL_DEPTH', observedValue: 0.4, thresholdValue: 0.25, scrollDepthRatio: 0.4 }),
    ]);
  });

  test('no title → nothing sent', async () => {
    const t = setup();
    t.state.ogTitle = null;
    t.state.docTitle = null;
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles()).toHaveLength(0);
    expect(t.probe().stopped).toBe(true);
  });

  test('the message carries no scroll samples, and the probe is stopped after a final answer', async () => {
    const t = setup();
    await t.script.start();
    const p = t.probe();
    p.emit(snapshot(31, 0.5));
    const serialized = JSON.stringify(t.articles()[0]);
    expect(serialized).not.toMatch(/positionRatio|scrollTrace|samples/);
    expect(Object.keys(t.articles()[0]!.item.events[0]!).sort()).toEqual(
      ['activeDwellSeconds', 'metric', 'observedValue', 'occurredAt', 'ruleVersion', 'thresholdValue'].sort(),
    );
    expect(p.stopped).toBe(false);
    await t.flush();
    expect(p.stopped).toBe(true);
    expect(p.samples).toEqual([]);
  });

  test('a new page load (new instance) for the same URL sends again', async () => {
    const first = setup();
    await first.script.start();
    first.probe().emit(snapshot(31, 0.5));
    const second = setup();
    await second.script.start();
    second.probe().emit(snapshot(31, 0.5));
    expect(first.articles()).toHaveLength(1);
    expect(second.articles()).toHaveLength(1);
  });

  test('stop() ends observation and nothing restarts', async () => {
    const t = setup();
    await t.script.start();
    t.script.stop();
    expect(t.probe().stopped).toBe(true);
    await t.navigate(B);
    t.advance(RECHECK_MS);
    t.script.onInput();
    await t.flush();
    expect(t.probes).toHaveLength(1);
    expect(t.checks()).toHaveLength(1);
  });
});

describe('ArticleCaptureScript: in-page navigation (R-9, R-10)', () => {
  test('a new path stops the old probe, drops its measurement and starts a new one', async () => {
    const t = setup();
    await t.script.start();
    const first = t.probe();
    first.emit(snapshot(29, 0.5));
    await t.navigate(B);
    expect(first.stopped).toBe(true);
    expect(t.probes).toHaveLength(2);
    expect(t.checks().map((c) => c.url)).toEqual([`${A}?utm=1#top`, B]);
    t.probe().emit(snapshot(5, 0.5));
    first.emit(snapshot(40, 0.5)); // a late snapshot from the old probe is ignored
    await t.flush();
    expect(t.articles()).toHaveLength(0);
  });

  test('a fragment-only or query-only change keeps the same probe', async () => {
    const t = setup();
    await t.script.start();
    await t.navigate(`${A}#section-2`);
    await t.navigate(`${A}?page=2`);
    t.probe().tick();
    expect(t.probes).toHaveLength(1);
    expect(t.probe().stopped).toBe(false);
    expect(t.checks()).toHaveLength(1);
  });

  test('the probe tick notices a pushState navigation', async () => {
    const t = setup();
    await t.script.start();
    t.state.url = B;
    t.probe().tick();
    await t.flush();
    expect(t.probes).toHaveLength(2);
  });

  test('A → B → A, each qualifying: A and B sent once each', async () => {
    const t = setup();
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    await t.navigate(B);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    await t.navigate(A);
    t.probes.at(-1)?.emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles().map((m) => m.item.sourceUrl)).toEqual([A, B]);
  });

  test('canonical is used before navigation and ignored after; title and description follow R-14/R-15', async () => {
    const t = setup({ canonical: 'https://docs.example.com/guide/canonical-a' });
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    t.state.canonical = 'https://docs.example.com/guide/canonical-a'; // stale tag after pushState
    await t.navigate(B);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    const [a, b] = t.articles().map((m) => m.item);
    expect(a).toMatchObject({ sourceUrl: 'https://docs.example.com/guide/canonical-a', title: TITLE, description: DESCRIPTION });
    expect(b).toMatchObject({ sourceUrl: B, title: 'Document title' });
    expect(b).not.toHaveProperty('description');
  });

  test('a cross-origin canonical is ignored', async () => {
    const t = setup({ canonical: 'https://other.example.org/a' });
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    expect(t.articles()[0]!.item.sourceUrl).toBe(A);
  });
});

describe('ArticleCaptureScript: answers (R-11)', () => {
  test('stale → measurement dropped, a new check, a new probe from zero', async () => {
    const t = setup({ save: (n) => (n === 1 ? { saved: false, stale: true } : { saved: true }) });
    await t.script.start();
    const first = t.probe();
    first.emit(snapshot(31, 0.5));
    await t.flush();
    expect(first.stopped).toBe(true);
    expect(t.checks()).toHaveLength(2);
    expect(t.probes).toHaveLength(2);
    t.probe().emit(snapshot(10, 0.5)); // a fresh probe starts from zero
    expect(t.articles()).toHaveLength(1);
    t.probe().emit(snapshot(30, 0.5));
    await t.flush();
    expect(t.articles()).toHaveLength(2);
    expect(t.articles()[1]!.epoch).toBe(3);
  });

  test('stale, then not allowed → no probe until a later check allows it', async () => {
    let allow = true;
    const t = setup({ allowed: () => allow, save: () => ({ saved: false, stale: true }) });
    await t.script.start();
    allow = false;
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.probes).toHaveLength(1);
    expect(t.checks()).toHaveLength(2);
  });

  test('saved: false (refused) → that URL is done for this page load', async () => {
    const t = setup({ save: () => ({ saved: false }) });
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.probe().stopped).toBe(true);
    await t.navigate(B);
    await t.navigate(A);
    expect(t.checks().map((c) => c.url)).toEqual([`${A}?utm=1#top`, B]);
    expect(t.articles()).toHaveLength(1);
  });

  test.each([
    ['a rejected send', () => Promise.reject(new Error('worker restarting'))],
    ['no usable answer', () => undefined],
  ])('%s → one retry no sooner than 5 s later with the same values', async (_name, firstAnswer) => {
    const t = setup({ save: (n) => (n === 1 ? firstAnswer() : { saved: true }) });
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.probe().stopped).toBe(false);
    t.advance(RECHECK_MS - 1);
    t.probe().emit(snapshot(35, 0.7));
    expect(t.articles()).toHaveLength(1);
    t.advance(1);
    t.probe().emit(snapshot(36, 0.8));
    await t.flush();
    t.probe().emit(snapshot(37, 0.9));
    expect(t.articles()).toHaveLength(2);
    expect(t.articles()[1]!.item).toEqual(t.articles()[0]!.item);
    expect(t.probe().stopped).toBe(true);
  });
});

describe('ArticleCaptureScript: development log (R-23)', () => {
  test('never receives the title, description or URL', async () => {
    const t = setup({ save: (n) => (n === 1 ? { saved: false, stale: true } : { saved: true }) });
    await t.script.start();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    await t.navigate(B);
    t.state.ogTitle = null;
    t.state.docTitle = null;
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.logs.length).toBeGreaterThan(0);
    const all = t.logs.join('\n');
    for (const secret of [TITLE, DESCRIPTION, 'docs.example.com', '/guide/']) expect(all).not.toContain(secret);
  });

  test('progress lines: at most every 5 s, at once when counting stops or starts, none after qualifying', async () => {
    const t = setup();
    await t.script.start();
    const progress = () => t.logs.filter((l) => l.startsWith('progress:'));
    t.probe().emit(snapshot(1, 0.1));
    expect(progress()).toEqual(['progress: 1 s of 30 s active, 10 % of 25 % scrolled — counting ""']);
    t.advance(1000);
    t.probe().emit(snapshot(2, 0.1));
    expect(progress()).toHaveLength(1); // throttled
    t.probe().emit({ ...snapshot(2, 0.1), visible: false });
    expect(progress().at(-1)).toContain('paused (tab hidden or window not focused)'); // state change: at once
    t.probe().emit({ ...snapshot(2, 0.1), idle: true });
    expect(progress().at(-1)).toContain('paused (no input in the last 30 s)');
    t.advance(PROGRESS_LOG_MS);
    t.probe().emit({ ...snapshot(2, 0.1), idle: true });
    expect(progress()).toHaveLength(4); // same state, but 5 s later
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    const count = progress().length;
    t.advance(PROGRESS_LOG_MS);
    t.probe().emit(snapshot(40, 0.6));
    expect(progress()).toHaveLength(count); // qualified: no more progress lines
  });
});

describe('ArticleCaptureScript: one measurement per article (BAC-78)', () => {
  const C = 'https://docs.example.com/guide/c';
  const CANONICAL = 'https://docs.example.com/canonical-a';
  const ARTICLE_1 = { name: 'article 1' };
  const ARTICLE_2 = { name: 'article 2' };
  const ARTICLE_3 = { name: 'article 3' };

  /** The site rewrites its URL with replaceState: `history.length` and the entry key stay the same (R-10). */
  const rewrite = (t: ReturnType<typeof setup>, to: string, docTitle: string) => {
    t.state.url = to;
    t.state.docTitle = docTitle;
    t.script.onUrlMaybeChanged();
  };
  /** The user scrolls so another article is at the window centre (R-2). */
  const scrollTo = (t: ReturnType<typeof setup>, article: object | null) => {
    t.state.reading = article;
    t.advance(READING_LOOKUP_MS);
    t.script.onScroll();
  };
  /** Infinite-scroll page: article 1 at the centre, then the site's first rewrite (early switch) starts article mode. */
  const articleMode = (t: ReturnType<typeof setup>) => {
    scrollTo(t, ARTICLE_1);
    rewrite(t, B, 'Title B');
  };

  test('a short <article> on a normal page (card, comment, excerpt) never changes the page measurement (R-3, R-4)', async () => {
    const t = setup();
    await t.script.start();
    for (const card of [ARTICLE_1, ARTICLE_2, ARTICLE_3]) scrollTo(t, card);
    t.probe().tick();
    expect(t.probes).toHaveLength(1);
    expect(t.probe().element).toBeNull(); // whole-page depth, as in v1
    expect(t.logs.some((l) => l.startsWith('article mode'))).toBe(false);
    t.probe().emit(snapshot(31, 0.3));
    await t.flush();
    expect(t.articles()[0]!.item).toMatchObject({ sourceUrl: A, title: TITLE });
  });

  test('a rewrite with an article at the centre starts article mode: the measurement adopts it and keeps its URL and dwell (R-4, R-12)', async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    await t.flush();
    expect(t.probes).toHaveLength(1);
    expect(t.probe().element).toBe(ARTICLE_1);
    expect(t.probe().stopped).toBe(false);
    expect(t.checks()).toHaveLength(1);
    expect(t.logs.some((l) => l.startsWith('article mode'))).toBe(true);
  });

  test('a rewrite in page mode without an article at the centre starts a new instance, as in BAC-49 (R-12)', async () => {
    const t = setup();
    await t.script.start();
    rewrite(t, B, 'Title B');
    await t.flush();
    expect(t.probes).toHaveLength(2);
    expect(t.probes[0]!.stopped).toBe(true);
    expect(t.probe().element).toBeNull();
  });

  test('N3: the first article noted was removed before the rewrite: the article at the centre now is adopted (R-4)', async () => {
    const t = setup();
    await t.script.start();
    scrollTo(t, ARTICLE_1);
    t.state.removed.add(ARTICLE_1); // the site re-rendered or dropped it
    t.state.reading = ARTICLE_2; // not looked up yet
    rewrite(t, B, 'Title B');
    expect(t.probes).toHaveLength(1);
    expect(t.probe().element).toBe(ARTICLE_2);
  });

  test('N2: a pushState between the last tick and a stale answer is a navigation: page mode, nothing carried over (R-10, R-11)', async () => {
    const t = setup({ save: () => ({ saved: false, stale: true }) });
    t.state.entry = 'entry-1';
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2);
    t.probe().emit(snapshot(31, 0.5)); // sent; the stale answer is still on its way
    t.state.entry = 'entry-2'; // the user follows a link (pushState) before the next tick
    t.state.url = C;
    await t.flush();
    expect(t.probes.slice(0, 2).every((p) => p.stopped)).toBe(true);
    expect(t.checks().map((c) => c.url)).toEqual([`${A}?utm=1#top`, C]); // one new check, for C
    expect(t.probes).toHaveLength(3);
    expect(t.probe().element).toBeNull(); // page mode: article mode not carried over
  });

  test('late switch at the first rewrite: article 1 keeps the load URL, the article at the centre takes the new one (R-4, R-13)', async () => {
    const t = setup();
    await t.script.start();
    scrollTo(t, ARTICLE_1);
    scrollTo(t, ARTICLE_2); // page mode: only noted
    expect(t.probes).toHaveLength(1);
    rewrite(t, B, 'Title B');
    const [first, second] = t.probes;
    expect(first!.element).toBe(ARTICLE_1);
    expect(first!.paused).toBe(true);
    expect(second!.element).toBe(ARTICLE_2);
    second!.emit(snapshot(31, 0.5));
    first!.emit(snapshot(31, 0.5)); // paused in reality; even so it keeps its own URL
    await t.flush();
    expect(t.articles().map((m) => [m.item.sourceUrl, m.item.title])).toEqual([[B, 'Title B'], [A, TITLE]]);
  });

  test('another article pauses the current one; coming back resumes it (R-5, R-7)', async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2);
    const [first, second] = t.probes;
    expect(t.probes).toHaveLength(2);
    expect(second!.element).toBe(ARTICLE_2);
    expect(first!.paused).toBe(true);
    scrollTo(t, ARTICLE_1);
    expect(t.probes).toHaveLength(2);
    expect(first!.paused).toBe(false);
    expect(second!.paused).toBe(true);
    expect(first!.stopped || second!.stopped).toBe(false);
  });

  test('no article at the centre (gap, advert, overlay) keeps the current one (R-5)', async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    scrollTo(t, null);
    t.probe().tick();
    expect(t.probes).toHaveLength(1);
    expect(t.probe().paused).toBe(false);
  });

  test('the reading element is looked up at most every 250 ms on scroll (R-2)', async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    t.state.reading = ARTICLE_2;
    t.advance(READING_LOOKUP_MS - 1);
    t.script.onScroll();
    expect(t.probes).toHaveLength(1);
    t.advance(1);
    t.script.onScroll();
    expect(t.probes).toHaveLength(2);
  });

  test.each([
    ['pushState (history.length grew; browser without the Navigation API)', null, (t: ReturnType<typeof setup>) => {
      t.state.history += 1;
      t.state.url = C;
      t.probe().tick();
    }],
    ['popstate (back or forward)', 'entry-1', (t: ReturnType<typeof setup>) => {
      t.state.url = C;
      t.script.onPopState();
    }],
    ['pushState after going back (history.length unchanged, new history entry key)', 'entry-1', (t: ReturnType<typeof setup>) => {
      t.state.entry = 'entry-2';
      t.state.url = C;
      t.probe().tick();
    }],
  ])('a navigation by %s ends every measurement and starts again in page mode (R-10, R-11)', async (_name, entry, navigate) => {
    const t = setup();
    t.state.entry = entry;
    await t.script.start();
    articleMode(t); // a rewrite keeps the entry key
    scrollTo(t, ARTICLE_2);
    expect(t.probes.some((p) => p.stopped)).toBe(false);
    navigate(t);
    await t.flush();
    expect(t.probes.slice(0, 2).every((p) => p.stopped)).toBe(true);
    expect(t.probes).toHaveLength(3);
    expect(t.probe().element).toBeNull(); // page mode again until the next rewrite
    expect(t.checks().map((c) => c.url)).toEqual([`${A}?utm=1#top`, C]);
  });

  test('article 1 read partly under the next URL is still saved under its own, with the meta tags (R-13, R-14)', async () => {
    const t = setup({ canonical: CANONICAL });
    await t.script.start();
    scrollTo(t, ARTICLE_1);
    t.probe().emit(snapshot(25, 0.1));
    rewrite(t, B, 'Title B'); // the next article's URL, while article 1 is still being read
    t.probe().emit(snapshot(30, 0.5));
    await t.flush();
    expect(t.articles()).toHaveLength(1);
    expect(t.articles()[0]!.item).toMatchObject({ sourceUrl: CANONICAL, title: TITLE, description: DESCRIPTION });
  });

  test('a later article is saved under its own URL and document.title, without canonical or description (R-13, R-14)', async () => {
    const t = setup({ canonical: CANONICAL });
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    const item = t.articles()[0]!.item;
    expect(item.sourceUrl).toBe(B); // not the canonical link, which describes article 1
    expect(item.title).toBe('Title B');
    expect(item).not.toHaveProperty('description');
    const logs = t.logs.join('\n');
    for (const secret of ['Title B', TITLE, 'docs.example.com']) expect(logs).not.toContain(secret);
  });

  test("each message carries only its own article's URL and title (R-16)", async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    t.probe().emit(snapshot(31, 1));
    await t.flush();
    scrollTo(t, ARTICLE_2);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    const [first, second] = t.articles().map((m) => JSON.stringify(m));
    for (const other of [B, 'Title B']) expect(first).not.toContain(other);
    for (const other of [A, TITLE, DESCRIPTION]) expect(second).not.toContain(other);
    for (const m of [first, second]) expect(m).not.toContain('samples');
  });

  test('real order 1: the site switches the URL before the user leaves article 1, who keeps reading it (R-13)', async () => {
    // Found on the test page: parked just past the switch, all 30 s were spent under article 2's URL.
    const t = setup();
    await t.script.start();
    articleMode(t);
    t.probe().emit(snapshot(31, 1));
    await t.flush();
    scrollTo(t, ARTICLE_2);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles().map((m) => [m.item.sourceUrl, m.item.title])).toEqual([[A, TITLE], [B, 'Title B']]);
  });

  test('real order 2: article 3 reaches the centre before the site switches the URL; it waits for its own (R-13, R-15)', async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2); // takes B
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    scrollTo(t, ARTICLE_3); // the URL still shows article 2's, which article 2 has
    const third = t.probe();
    third.emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles()).toHaveLength(1); // never sent under article 2's URL
    expect(third.stopped).toBe(false);
    rewrite(t, C, 'Title C');
    third.emit(snapshot(32, 0.5));
    await t.flush();
    expect(t.articles().map((m) => [m.item.sourceUrl, m.item.title])).toEqual([[B, 'Title B'], [C, 'Title C']]);
  });

  test("scrolling back to article 1 under article 2's URL changes nothing for either (R-13)", async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2);
    scrollTo(t, ARTICLE_1);
    t.probes[0]!.emit(snapshot(31, 1)); // article 1's probe, resumed
    await t.flush();
    expect(t.articles()[0]!.item).toMatchObject({ sourceUrl: A, title: TITLE });
  });

  test('a finished article still lets the next one start on scroll (R-5)', async () => {
    const t = setup();
    await t.script.start();
    scrollTo(t, ARTICLE_1);
    t.probe().emit(snapshot(31, 0.5)); // sent in page mode
    await t.flush();
    expect(t.probe().stopped).toBe(true);
    rewrite(t, B, 'Title B');
    scrollTo(t, ARTICLE_2);
    t.probe().emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles().map((m) => m.item.sourceUrl)).toEqual([A, B]);
  });

  test("after a stale answer, an article reached before the URL switch can't take a neighbour's URL (R-13)", async () => {
    const t = setup({ save: (n) => (n === 1 ? { saved: false, stale: true } : { saved: true }) });
    await t.script.start();
    articleMode(t);
    scrollTo(t, ARTICLE_2); // takes B
    t.probe().emit(snapshot(31, 0.5)); // stale: every measurement dropped, asked again
    await t.flush();
    scrollTo(t, ARTICLE_3); // late switch: the URL still shows article 2's
    expect(t.checks()).toHaveLength(2);
    const third = t.probe();
    expect(third.element).toBe(ARTICLE_3);
    third.emit(snapshot(31, 0.5));
    await t.flush();
    expect(t.articles()).toHaveLength(1); // not sent under B
    rewrite(t, C, 'Title C');
    third.emit(snapshot(32, 0.5));
    scrollTo(t, ARTICLE_2);
    t.probes[2]!.emit(snapshot(31, 0.5)); // article 2's new measurement gets B back
    await t.flush();
    expect(t.articles().slice(1).map((m) => [m.item.sourceUrl, m.item.title])).toEqual([[C, 'Title C'], [B, 'Title B']]);
  });

  test(`at most ${MAX_READERS} measurements; the one current longest ago is dropped (R-16)`, async () => {
    const t = setup();
    await t.script.start();
    articleMode(t);
    for (let i = 0; i < MAX_READERS; i += 1) scrollTo(t, { name: `article ${i}` });
    expect(t.probes).toHaveLength(MAX_READERS + 1);
    expect(t.probes[0]!.stopped).toBe(true);
    expect(t.probes[0]!.samples).toEqual([]);
    expect(t.probes.filter((p) => !p.stopped)).toHaveLength(MAX_READERS);
  });
});
