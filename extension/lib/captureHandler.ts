// EngagementDetector.onSignal (class diagram v3): the background side of capture.
// The content script measures; this re-checks everything before saving (BAC-8 R-14).
import { type CaptureBlock, decideCapture } from './captureRules';
import { isActive } from './consentManager';
import { articleSourceUrl, isArticleUrlAllowed, isUrlAllowed, isYouTubeHost } from './urlRules';
import { youtubeVideoId, youtubeWatchUrl } from './urlRules';
import { buildArticleItem, isArticleEngaged, isEngaged, ratio, WATCH_RATIO_RULE } from './engagement';
import { ExtensionStorage, NotSignedInError } from './extensionStorage';
import { effectiveRule } from './privacySettings';
import type { CaptureFields, EngagementEventInput } from './types';

export type CaptureRequest =
  | { type: 'capture-check'; url: string; contentType?: 'VIDEO' | 'ARTICLE' }
  | { type: 'capture-video'; item: CaptureFields; uid: string; epoch: number }
  | { type: 'capture-article'; item: CaptureFields; uid: string; epoch: number };

/** The answer to a video `capture-check` (BAC-8). */
export type CaptureCheckResponse =
  | { allowed: false; reason: CaptureBlock | 'NOT_A_VIDEO' }
  | { allowed: true; threshold: number; continuationTimeSec: number; uid: string; epoch: number };

/** The answer to an article `capture-check` (BAC-49 R-4): the rule is fixed, so no settings. */
export type ArticleCheckResponse =
  | { allowed: false; reason: CaptureBlock | 'NOT_AN_ARTICLE' }
  | { allowed: true; uid: string; epoch: number };

/** What the background knows about the message beyond its body (BAC-49 R-2, R-18). */
export interface CaptureContext {
  /** Origin of `sender.url`. In-page navigation can't leave it (`pushState` is same-origin). */
  senderOrigin?: string;
  /** The extension's own dashboard and API origins, never captured (Decision 10). */
  ownOrigins?: readonly string[];
}

export interface CaptureSaveResponse {
  saved: boolean;
  /** The account or permissions changed since the check: the content script must start over. */
  stale?: boolean;
}

export interface MessageSender {
  id?: string;
  tab?: { incognito?: boolean };
  url?: string;
}

function senderUrl(sender: MessageSender, ownId: string): URL | null {
  // Never from an incognito tab, even if the manifest key were lost (BAC-49 R-5).
  if (sender.id !== ownId || !sender.tab || sender.tab.incognito || !sender.url) return null;
  try {
    return new URL(sender.url);
  } catch {
    return null;
  }
}

/** Only `www.youtube.com` tabs may send video capture messages (R-14, R-17). */
export function isYouTubeSender(sender: MessageSender, ownId: string): boolean {
  const u = senderUrl(sender, ownId);
  return !!u && u.protocol === 'https:' && u.hostname === 'www.youtube.com';
}

/** The article content script: a normal http(s) tab that is not on YouTube (BAC-49 R-17). */
export function isArticleSender(sender: MessageSender, ownId: string): boolean {
  const u = senderUrl(sender, ownId);
  return !!u && (u.protocol === 'https:' || u.protocol === 'http:') && !isYouTubeHost(u.hostname);
}

function isArticleRequest(request: CaptureRequest): boolean {
  return request.type === 'capture-article' || (request.type === 'capture-check' && request.contentType === 'ARTICLE');
}

/** Article messages need the article sender, video messages the YouTube sender (BAC-49 R-17). */
export function isSenderAllowed(request: CaptureRequest, sender: MessageSender, ownId: string): boolean {
  return isArticleRequest(request) ? isArticleSender(sender, ownId) : isYouTubeSender(sender, ownId);
}

export function isCaptureRequest(request: unknown): request is CaptureRequest {
  const type = (request as { type?: unknown } | null)?.type;
  return type === 'capture-check' || type === 'capture-video' || type === 'capture-article';
}

/**
 * Handles a capture message from one of the content scripts. Article messages (BAC-49) also
 * need `context`: the item's URL must have the sender tab's origin, which in-page navigation
 * can't leave. YouTube messages don't compare the sender's URL with the video: Chrome's `sender.url` keeps the address the tab loaded with and doesn't follow
 * YouTube's in-page navigation (home page → video). Only this extension's own content
 * script on www.youtube.com can send these (`isYouTubeSender`), and the item is checked here.
 */
export async function handleCapture(
  request: CaptureRequest,
  context: CaptureContext = {},
): Promise<CaptureCheckResponse | ArticleCheckResponse | CaptureSaveResponse> {
  const ownOrigins = context.ownOrigins ?? [];
  if (request.type === 'capture-check' && request.contentType === 'ARTICLE') {
    const url = String(request.url);
    // R-2 without the user's exclusions (YouTube, search pages, our own origins, never-captured
    // paths); `decideCapture` then checks account, consent, pause and `excludedSites`.
    if (!isArticleUrlAllowed(url, [], ownOrigins)) return { allowed: false, reason: 'NOT_AN_ARTICLE' };
    const decision = await decideCapture(url, 'ARTICLE');
    if (!decision.allowed) return decision;
    return { allowed: true, uid: decision.uid, epoch: decision.epoch };
  }
  if (request.type === 'capture-article') {
    return saveArticle(request.item, request.uid, request.epoch, context.senderOrigin, ownOrigins);
  }
  if (request.type === 'capture-check') {
    if (!youtubeVideoId(String(request.url))) return { allowed: false, reason: 'NOT_A_VIDEO' };
    const decision = await decideCapture(request.url, 'VIDEO');
    if (!decision.allowed) return decision;
    const { settings, uid, epoch } = decision;
    // Never weaker than BAC-7, whatever is stored (BAC-48 R-16).
    const { threshold, continuationTimeSec } = effectiveRule(settings);
    return { allowed: true, threshold, continuationTimeSec, uid, epoch };
  }
  return saveVideo(request.item, request.uid, request.epoch);
}

const MAX_TITLE = 1000;
const MAX_DESCRIPTION = 5000;

async function saveVideo(item: CaptureFields, uid: unknown, epoch: unknown): Promise<CaptureSaveResponse> {
  if (!isValidVideoItem(item) || typeof uid !== 'string' || typeof epoch !== 'number') return { saved: false };
  const account = await ExtensionStorage.getActiveAccount();
  if (account?.uid !== uid) return { saved: false, stale: true };
  const event = item.events[0]!;
  const watched = event.watchedSeconds!;
  const duration = event.videoDurationSeconds!;
  let refused = false;
  let saved;
  try {
    // Permission is re-checked inside the same locked step that writes, for the account that was checked.
    saved = await ExtensionStorage.forAccount(uid).savePendingIf(epoch, ({ consent, settings }) => {
      // The current rule, re-read here, so a raised rule also applies to a video being measured (BAC-48 R-16, R-17).
      const rule = effectiveRule(settings);
      refused =
        !isActive(consent) ||
        !consent.record.allowedTypes.includes('VIDEO') ||
        settings.trackingPaused ||
        !isUrlAllowed(item.sourceUrl, settings.excludedSites) ||
        !isEngaged(watched, duration, rule);
      if (refused) return null;
      // Store values computed here, not the sender's claims.
      return {
        platform: 'YOUTUBE',
        platformItemId: item.platformItemId,
        sourceUrl: item.sourceUrl,
        title: item.title,
        ...(item.description ? { description: item.description } : {}),
        contentType: 'VIDEO',
        capturedAt: item.capturedAt,
        events: [
          {
            occurredAt: event.occurredAt,
            metric: 'WATCH_RATIO',
            observedValue: ratio(watched, duration),
            thresholdValue: rule.threshold,
            ruleVersion: WATCH_RATIO_RULE,
            watchedSeconds: watched,
            videoDurationSeconds: duration,
          },
        ],
      };
    });
  } catch (e) {
    if (e instanceof NotSignedInError) return { saved: false, stale: true };
    throw e;
  }
  return saved ? { saved: true } : { saved: false, ...(refused ? {} : { stale: true }) };
}

function isFiniteNonNegative(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && !Number.isNaN(Date.parse(s));
}

/** Shape check for a video item from the content script (R-10, R-14). */
export function isValidVideoItem(item: unknown): item is CaptureFields {
  if (!item || typeof item !== 'object') return false;
  const i = item as Partial<CaptureFields>;
  const id = i.platformItemId;
  if (i.platform !== 'YOUTUBE' || i.contentType !== 'VIDEO' || typeof id !== 'string') return false;
  if (youtubeVideoId(youtubeWatchUrl(id)) !== id || i.sourceUrl !== youtubeWatchUrl(id)) return false;
  if (typeof i.title !== 'string' || i.title.trim().length === 0 || i.title.length > MAX_TITLE) return false;
  if (i.description !== undefined && (typeof i.description !== 'string' || i.description.length > MAX_DESCRIPTION)) {
    return false;
  }
  if (!isIsoDate(i.capturedAt) || !Array.isArray(i.events) || i.events.length !== 1) return false;
  const e = i.events[0];
  return (
    !!e &&
    e.metric === 'WATCH_RATIO' &&
    isIsoDate(e.occurredAt) &&
    isFiniteNonNegative(e.watchedSeconds) &&
    isFiniteNonNegative(e.videoDurationSeconds) &&
    e.videoDurationSeconds > 0
  );
}

// ---- Articles (BAC-49) ----

async function saveArticle(
  item: CaptureFields,
  uid: unknown,
  epoch: unknown,
  senderOrigin: string | undefined,
  ownOrigins: readonly string[],
): Promise<CaptureSaveResponse> {
  if (!senderOrigin || !isValidArticleItem(item, senderOrigin, ownOrigins)) return { saved: false };
  if (typeof uid !== 'string' || typeof epoch !== 'number') return { saved: false };
  const account = await ExtensionStorage.getActiveAccount();
  if (account?.uid !== uid) return { saved: false, stale: true };
  const dwell = articleEvent(item, 'DWELL')!;
  const depth = articleEvent(item, 'SCROLL_DEPTH')!;
  const activeDwellSeconds = dwell.activeDwellSeconds!;
  const scrollDepthRatio = depth.scrollDepthRatio!;
  if (!isArticleEngaged(activeDwellSeconds, scrollDepthRatio)) return { saved: false };
  let refused = false;
  let saved;
  try {
    // R-19: permission is re-checked inside the same locked step that writes.
    saved = await ExtensionStorage.forAccount(uid).savePendingIf(epoch, ({ consent, settings }) => {
      refused =
        !isActive(consent) ||
        !consent.record.allowedTypes.includes('ARTICLE') ||
        settings.trackingPaused ||
        !isArticleUrlAllowed(item.sourceUrl, settings.excludedSites, ownOrigins);
      if (refused) return null;
      // Thresholds and rule version are the background's own, not the sender's (R-18).
      const built = buildArticleItem({
        sourceUrl: item.sourceUrl,
        title: item.title,
        description: item.description,
        activeDwellSeconds,
        scrollDepthRatio,
        at: new Date(dwell.occurredAt),
      });
      return { ...built, capturedAt: item.capturedAt };
    });
  } catch (e) {
    if (e instanceof NotSignedInError) return { saved: false, stale: true };
    throw e;
  }
  return saved ? { saved: true } : { saved: false, ...(refused ? {} : { stale: true }) };
}

function articleEvent(item: Partial<CaptureFields>, metric: 'DWELL' | 'SCROLL_DEPTH'): EngagementEventInput | undefined {
  return Array.isArray(item.events) ? item.events.find((e) => e?.metric === metric) : undefined;
}

/**
 * Shape check for an article item from the content script (BAC-49 R-18): a normalized URL on
 * the sender tab's origin that passes R-2, a title, an optional description, and exactly one
 * `DWELL` and one `SCROLL_DEPTH` event with finite values.
 */
export function isValidArticleItem(item: unknown, senderOrigin: string, ownOrigins: readonly string[] = []): item is CaptureFields {
  if (!item || typeof item !== 'object') return false;
  const i = item as Partial<CaptureFields>;
  if (i.platform !== 'WEB' || i.contentType !== 'ARTICLE' || i.platformItemId !== undefined) return false;
  if (typeof i.sourceUrl !== 'string' || articleSourceUrl(i.sourceUrl, null) !== i.sourceUrl) return false;
  if (new URL(i.sourceUrl).origin !== senderOrigin || !isArticleUrlAllowed(i.sourceUrl, [], ownOrigins)) return false;
  if (typeof i.title !== 'string' || i.title.trim().length === 0 || i.title.length > MAX_TITLE) return false;
  if (i.description !== undefined && (typeof i.description !== 'string' || i.description.length > MAX_DESCRIPTION)) {
    return false;
  }
  if (!isIsoDate(i.capturedAt) || !Array.isArray(i.events) || i.events.length !== 2) return false;
  const dwell = articleEvent(i, 'DWELL');
  const depth = articleEvent(i, 'SCROLL_DEPTH');
  return (
    !!dwell &&
    !!depth &&
    isIsoDate(dwell.occurredAt) &&
    isIsoDate(depth.occurredAt) &&
    isFiniteNonNegative(dwell.activeDwellSeconds) &&
    isFiniteNonNegative(depth.scrollDepthRatio) &&
    depth.scrollDepthRatio <= 1
  );
}
