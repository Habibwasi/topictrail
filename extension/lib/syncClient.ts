// SyncClient (class diagram v3): talks to the TopicTrail API for one account.
// Plain TypeScript with `fetch` and the token passed in, so tests need neither a
// browser nor Firebase (BAC-32 R-24). Nothing here writes to the console (R-11).
import type { ConsentInput, ConsentState, Problem, ProblemCode, ServerUserSettings, UploadResponse, UserSettingsUpdate } from './apiTypes';
import { SessionEnded } from './auth';
import { isActive } from './consentManager';
import type { AccountStore } from './extensionStorage';
import { applySiteChanges } from './privacySettings';
import type { PendingItem, SiteChange, StoredConsent, SyncErrorCode, UserSettings } from './types';

export const BATCH_SIZE = 100;

/** A failed request. `kind` is the problem `code`, or derived from the status when there is no problem body (R-11). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly kind: ProblemCode | 'NETWORK' | 'SESSION_EXPIRED' | 'UNEXPECTED',
    readonly retryAfterSec: number | null = null,
  ) {
    // The message never contains the response body or anything captured.
    super(`API request failed: ${kind}`);
    this.name = 'ApiError';
  }

  /** What the popup and the backoff need to know. */
  get syncCode(): SyncErrorCode {
    switch (this.kind) {
      case 'NETWORK':
      case 'SESSION_EXPIRED':
      case 'SIGNUP_CLOSED':
      case 'CONSENT_REQUIRED':
      case 'TRACKING_PAUSED':
      case 'RATE_LIMITED':
        return this.kind;
      case 'INTERNAL':
      case 'UNAVAILABLE':
        return 'SERVER';
      default:
        return this.status >= 500 ? 'SERVER' : 'UNEXPECTED';
    }
  }
}

const KNOWN_CODES: readonly ProblemCode[] = [
  'UNAUTHENTICATED',
  'SIGNUP_CLOSED',
  'CONSENT_REQUIRED',
  'NOT_FOUND',
  'TRACKING_PAUSED',
  'PAYLOAD_TOO_LARGE',
  'VALIDATION_FAILED',
  'RATE_LIMITED',
  'INTERNAL',
  'UNAVAILABLE',
];

function kindFromStatus(status: number): ApiError['kind'] {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 413) return 'PAYLOAD_TOO_LARGE';
  if (status === 422) return 'VALIDATION_FAILED';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 503) return 'UNAVAILABLE';
  if (status >= 500) return 'INTERNAL';
  return 'UNEXPECTED';
}

async function toApiError(res: Response): Promise<ApiError> {
  let code: ProblemCode | null = null;
  if ((res.headers.get('Content-Type') ?? '').includes('json')) {
    try {
      const body = (await res.json()) as Partial<Problem>;
      if (body.code && KNOWN_CODES.includes(body.code)) code = body.code;
    } catch {
      // Not a problem body: fall back to the status.
    }
  }
  const retryAfter = Number(res.headers.get('Retry-After'));
  return new ApiError(res.status, code ?? kindFromStatus(res.status), Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null);
}

export interface SyncClientDeps {
  baseUrl: string;
  fetch: typeof fetch;
  /** A valid Firebase ID token; `true` forces a refresh (after a 401, R-10). */
  getIdToken(forceRefresh: boolean): Promise<string>;
  signal?: AbortSignal;
  /** The account this client syncs. */
  store: AccountStore;
}

export interface UploadResult {
  accepted: number;
  rejected: number;
  /** Moved to the "couldn't upload" list (R-15). */
  failed: number;
}

export function createSyncClient({ baseUrl, fetch, getIdToken, signal, store }: SyncClientDeps) {
  async function send(method: string, path: string, body: unknown, token: string): Promise<Response> {
    signal?.throwIfAborted();
    try {
      return await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch {
      throw new ApiError(0, 'NETWORK');
    }
  }

  /** The token, or why there is none: an ended session, or a temporary (network) problem. */
  async function token(forceRefresh: boolean): Promise<string> {
    try {
      return await getIdToken(forceRefresh);
    } catch (e) {
      throw e instanceof SessionEnded ? new ApiError(401, 'SESSION_EXPIRED') : new ApiError(0, 'NETWORK');
    }
  }

  /** One request with the bearer token; a 401 refreshes the token and retries once (R-9, R-10). */
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res = await send(method, path, body, await token(false));
    signal?.throwIfAborted();
    if (res.status === 401) {
      res = await send(method, path, body, await token(true));
      signal?.throwIfAborted();
      // A refused first sign-up is not an ended session: say so (BAC-42 R-19).
      if (res.status === 401) {
        const error = await toApiError(res);
        throw error.kind === 'SIGNUP_CLOSED' ? error : new ApiError(401, 'SESSION_EXPIRED');
      }
    }
    if (!res.ok) throw await toApiError(res);
    const result = (await res.json()) as T;
    signal?.throwIfAborted();
    return result;
  }

  /** `GET /v1/settings` into the cache, keeping an unpushed local pause choice (R-18). */
  async function fetchSettings(): Promise<UserSettings> {
    return (await fetchFresh()).settings;
  }

  /** What a settings response gave: the server's own values, and the device's view after merging (BAC-48 R-19). */
  interface Fresh {
    server: ServerUserSettings;
    settings: UserSettings;
  }

  async function fetchFresh(): Promise<Fresh> {
    const server = await request<ServerUserSettings>('GET', '/v1/settings');
    return { server, settings: await store.applyServerSettings(server) };
  }

  /** `PATCH /v1/settings` (R-17). Clears the push flag when the sent value is still current. */
  async function updateSettings(partial: UserSettingsUpdate): Promise<UserSettings> {
    return (await updateFresh(partial)).settings;
  }

  async function updateFresh(partial: UserSettingsUpdate): Promise<Fresh> {
    const server = await request<ServerUserSettings>('PATCH', '/v1/settings', partial);
    if (partial.trackingPaused !== undefined) await store.markSettingsPushed({ trackingPaused: partial.trackingPaused });
    return { server, settings: await store.applyServerSettings(server) };
  }

  /**
   * `PATCH /v1/settings`; a `403 CONSENT_REQUIRED` runs the consent check instead of
   * re-sending consent (BAC-59 R-23). The error is still thrown so the backoff applies.
   */
  async function pushSettings(partial: UserSettingsUpdate): Promise<Fresh> {
    try {
      return await updateFresh(partial);
    } catch (e) {
      await checkConsentAfter(e);
      throw e;
    }
  }

  /**
   * The one `PATCH` for everything but the pause (BAC-48 R-19): the site changes, applied in order
   * to the server's list from `fresh`, and the video rule. Only what was sent is cleared, and only
   * after a `200`. A `422` is not a sync failure (R-21): the changes stay in effect on the device,
   * are marked refused and are not sent again until the user changes them.
   */
  async function pushOther(fresh: Fresh): Promise<UserSettings> {
    const [state, local] = await Promise.all([store.getSyncState(), store.getSettings()]);
    const sites = state.siteChanges;
    const rule = { engagementThreshold: local.engagementThreshold, continuationTimeSec: local.continuationTimeSec };
    const sendRule = state.ruleDirty && !state.ruleRejected;
    if (sites.length === 0 && !sendRule) return fresh.settings;
    const body: UserSettingsUpdate = {
      ...(sites.length > 0 ? { excludedSites: applySiteChanges(fresh.server.excludedSites, sites) } : {}),
      ...(sendRule ? rule : {}),
    };
    let server: ServerUserSettings;
    try {
      server = await request<ServerUserSettings>('PATCH', '/v1/settings', body);
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof ApiError && e.kind === 'VALIDATION_FAILED') {
        // `saveRule` only stores values the server accepts, so a refused body with sites in it
        // was refused for the sites. The rule stays unsaved and goes alone in the next sync.
        if (sites.length > 0) return pushSitesOneByOne(fresh.server, sites);
        await store.rejectRule(rule);
        return store.getSettings();
      }
      await checkConsentAfter(e);
      throw e;
    }
    if (sites.length > 0) await store.markSitesPushed(sites);
    if (sendRule) await store.markRulePushed(rule);
    return store.applyServerSettings(server);
  }

  /**
   * After a `422` on the combined `PATCH` (BAC-48 R-21): sends the site changes one at a time,
   * in order, so only the change the server actually refuses is marked refused. A refused add
   * stays in effect on the device. A refused removal is dropped, so the site stays excluded:
   * a removal must never be replayed over the server's list (it could undo a dashboard add).
   */
  async function pushSitesOneByOne(start: ServerUserSettings, sites: readonly SiteChange[]): Promise<UserSettings> {
    let server = start;
    for (const change of sites) {
      const before = server.excludedSites;
      const list = applySiteChanges(before, [change]);
      if (list.length === before.length && list.every((h, i) => h === before[i])) {
        await store.markSitesPushed([change]); // nothing to send for this change
        continue;
      }
      try {
        server = await request<ServerUserSettings>('PATCH', '/v1/settings', { excludedSites: list });
        await store.markSitesPushed([change]);
      } catch (e) {
        signal?.throwIfAborted();
        if (!(e instanceof ApiError && e.kind === 'VALIDATION_FAILED')) {
          await checkConsentAfter(e);
          throw e;
        }
        if (change.op === 'add') await store.rejectSiteChanges([change]);
        else await store.markSitesPushed([change]);
      }
    }
    return store.applyServerSettings(server);
  }

  /**
   * `GET /v1/consent` (BAC-59 R-22). When the server has no active consent although this
   * device's synced consent says active, it was withdrawn elsewhere (the dashboard): apply
   * that locally. Returns false when consent turned out to be withdrawn.
   */
  async function checkConsent(): Promise<boolean> {
    const consent = await store.getConsent();
    if (!consent?.synced || !isActive(consent)) return isActive(consent);
    const state = await request<ConsentState>('GET', '/v1/consent');
    if (state.active) return true;
    return !(await store.withdrawnElsewhere(consent));
  }

  /** After a `CONSENT_REQUIRED`: the R-22 check, at once (BAC-59 R-23). Other errors pass. */
  async function checkConsentAfter(e: unknown): Promise<void> {
    signal?.throwIfAborted();
    if (!(e instanceof ApiError && e.kind === 'CONSENT_REQUIRED')) return;
    // The original error is what the caller reports; a failed check is retried next sync.
    await checkConsent().catch(() => undefined);
  }

  /**
   * Gives (`POST`) or revokes (`DELETE`) consent on the server, then marks it synced (R-16).
   * Only a consent not yet synced is ever sent; a synced one is never sent again (BAC-59 R-23).
   */
  async function sendConsent(consent: StoredConsent): Promise<void> {
    if (consent.synced) return;
    if (consent.record.revokedAt) {
      const server = await request<ServerUserSettings>('DELETE', '/v1/consent');
      await store.markConsentSynced(consent);
      await store.applyServerSettings(server);
      return;
    }
    const input: ConsentInput = { consentVersion: consent.record.consentVersion, allowedTypes: consent.record.allowedTypes };
    await request('POST', '/v1/consent', input);
    await store.markConsentSynced(consent);
  }

  /**
   * Re-read before every upload request: a withdrawal, pause or deletion during an earlier
   * request must stop the old snapshot from leaving the device, and an item of a site excluded
   * in the meantime is deleted, never sent (BAC-48 R-12). Returns the items that may still be
   * sent, or `null` when nothing may be sent any more.
   */
  async function stillSendable(items: PendingItem[]): Promise<PendingItem[] | null> {
    const [consent, settings] = await Promise.all([store.getConsent(), store.getSettings()]);
    if (!isActive(consent) || settings.trackingPaused) return null;
    const queued = new Set((await store.dropExcluded()).map((c) => c.clientItemId));
    return items.filter((i) => queued.has(i.clientItemId));
  }

  /** Sends one batch; on 413 or 422 splits it, and moves a single invalid item aside (R-15). */
  async function sendBatch(items: PendingItem[], result: UploadResult): Promise<number | null> {
    let res: UploadResponse;
    try {
      res = await request<UploadResponse>('POST', '/v1/sync/items', { items });
    } catch (e) {
      signal?.throwIfAborted();
      const splittable = e instanceof ApiError && (e.kind === 'PAYLOAD_TOO_LARGE' || e.kind === 'VALIDATION_FAILED');
      if (!splittable) throw e;
      if (items.length === 1) {
        await store.moveToFailed([items[0]!.clientItemId]);
        result.failed += 1;
        return null;
      }
      const mid = Math.ceil(items.length / 2);
      const generations: (number | null)[] = [];
      for (const half of [items.slice(0, mid), items.slice(mid)]) {
        // Each half is a new request, so it gets the same check as a new batch (BAC-48 R-12).
        const left = await stillSendable(half);
        if (left === null) break;
        if (left.length > 0) generations.push(await sendBatch(left, result));
      }
      const known = generations.filter((g): g is number => g !== null);
      return known.length > 0 ? Math.max(...known) : null;
    }
    // Only ids from this batch are removed (R-13).
    const inBatch = new Set(items.map((i) => i.clientItemId));
    const accepted = res.acceptedIds.filter((id) => inBatch.has(id));
    const rejected = res.rejected.map((r) => r.clientItemId).filter((id) => inBatch.has(id));
    await store.removeSent([...accepted, ...rejected]);
    result.accepted += accepted.length;
    result.rejected += rejected.length;
    return res.archiveGeneration;
  }

  /** `POST /v1/sync/items` for the whole queue, oldest first, at most 100 per request (R-12 to R-15). */
  async function uploadPending(): Promise<UploadResult> {
    const result: UploadResult = { accepted: 0, rejected: 0, failed: 0 };
    const queue = await store.loadPending();
    let newestGeneration = -1;
    try {
      for (let i = 0; i < queue.length; i += BATCH_SIZE) {
        const batch = await stillSendable(queue.slice(i, i + BATCH_SIZE));
        if (batch === null) break;
        if (batch.length === 0) continue;
        const generation = await sendBatch(batch, result);
        if (generation !== null) newestGeneration = Math.max(newestGeneration, generation);
      }
    } catch (e) {
      // The server says it has no consent: check it, never re-send ours (BAC-59 R-23).
      await checkConsentAfter(e);
      throw e;
    }
    if (newestGeneration > (await store.getSettings()).archiveGeneration) await fetchSettings();
    return result;
  }

  /**
   * One full sync: consent first, then the settings push or fetch, then the upload.
   * Uploads only with active consent and tracking on; the server would refuse otherwise.
   */
  async function syncAll(): Promise<UploadResult | null> {
    const consent = await store.getConsent();
    if (consent && !consent.synced) await sendConsent(consent);
    // A synced, active consent may have been withdrawn in the dashboard (BAC-59 R-22).
    else if (isActive(consent) && !(await checkConsent())) return null;

    const [settings, state] = await Promise.all([store.getSettings(), store.getSyncState()]);
    // The pause goes first and alone (BAC-48 Decision 10); everything else follows in one PATCH.
    const fresh = state.settingsDirty
      ? await pushSettings({ trackingPaused: settings.trackingPaused })
      : await fetchFresh();
    const current = await pushOther(fresh);

    if (!isActive(consent) || current.trackingPaused) return null;
    return uploadPending();
  }

  return { fetchSettings, updateSettings, sendConsent, checkConsent, uploadPending, syncAll };
}

export type SyncClient = ReturnType<typeof createSyncClient>;
