// EngagementDetector.onSignal (class diagram v3): the background side of capture.
// The content script measures; this re-checks everything before saving (BAC-8 R-14).
import { type CaptureBlock, decideCapture } from './captureRules';
import { isActive } from './consentManager';
import { isUrlAllowed } from './urlRules';
import { youtubeVideoId, youtubeWatchUrl } from './urlRules';
import { isEngaged, ratio, WATCH_RATIO_RULE } from './engagement';
import { ExtensionStorage, NotSignedInError } from './extensionStorage';
import type { CaptureFields } from './types';

export type CaptureRequest =
  | { type: 'capture-check'; url: string }
  | { type: 'capture-video'; item: CaptureFields; uid: string; epoch: number };

export type CaptureCheckResponse =
  | { allowed: false; reason: CaptureBlock | 'NOT_A_VIDEO' }
  | { allowed: true; threshold: number; continuationTimeSec: number; uid: string; epoch: number };

export interface CaptureSaveResponse {
  saved: boolean;
  /** The account or permissions changed since the check: the content script must start over. */
  stale?: boolean;
}

/** Only `www.youtube.com` tabs may send capture messages (R-14, R-17). */
export function isYouTubeSender(sender: { id?: string; tab?: unknown; url?: string }, ownId: string): boolean {
  if (sender.id !== ownId || !sender.tab || !sender.url) return false;
  try {
    const u = new URL(sender.url);
    return u.protocol === 'https:' && u.hostname === 'www.youtube.com';
  } catch {
    return false;
  }
}

export function isCaptureRequest(request: unknown): request is CaptureRequest {
  const type = (request as { type?: unknown } | null)?.type;
  return type === 'capture-check' || type === 'capture-video';
}

/**
 * Handles a message from the YouTube content script. The sender's URL is not compared with
 * the video: Chrome's `sender.url` keeps the address the tab loaded with and doesn't follow
 * YouTube's in-page navigation (home page → video). Only this extension's own content
 * script on www.youtube.com can send these (`isYouTubeSender`), and the item is checked here.
 */
export async function handleCapture(request: CaptureRequest): Promise<CaptureCheckResponse | CaptureSaveResponse> {
  if (request.type === 'capture-check') {
    if (!youtubeVideoId(String(request.url))) return { allowed: false, reason: 'NOT_A_VIDEO' };
    const decision = await decideCapture(request.url, 'VIDEO');
    if (!decision.allowed) return decision;
    const { settings, uid, epoch } = decision;
    return { allowed: true, threshold: settings.engagementThreshold, continuationTimeSec: settings.continuationTimeSec, uid, epoch };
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
      const rule = { threshold: settings.engagementThreshold, continuationTimeSec: settings.continuationTimeSec };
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
            thresholdValue: settings.engagementThreshold,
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
