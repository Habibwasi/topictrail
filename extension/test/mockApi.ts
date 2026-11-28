// In-memory fake of the TopicTrail API, following docs/design/api/openapi.yaml
// (BAC-32 plan step 3). Request bodies are validated against the spec's schemas,
// so a client that drifts from the spec gets 422 here too (R-25).
import type { ServerUserSettings, UploadResponse } from '../lib/apiTypes';
import { normalizeHost } from '../lib/privacySettings';
import type { ConsentRecord, PendingItem } from '../lib/types';
import { schemaErrors, type SchemaName } from './openapi';

export const BASE_URL = 'https://api.test';

interface MockUser {
  settings: ServerUserSettings;
  consent: ConsentRecord | null;
  items: Map<string, PendingItem>;
}

export interface LoggedRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

type Failure = { status: number; code?: string; headers?: Record<string, string>; plain?: boolean } | 'network';

export interface MockApi {
  fetch: typeof fetch;
  /** Every request, in order. */
  log: LoggedRequest[];
  /** Tokens the server accepts, mapped to the user they belong to. */
  tokens: Map<string, string>;
  user(uid: string): MockUser;
  /** The next `count` requests (optionally only to `path`, or `METHOD path`) fail like this. */
  failNext(failure: Failure, count?: number, path?: string): void;
  /** Answer 422 to a `PATCH /v1/settings` that carries these fields (as the server does for a host it refuses). */
  refuseSettings: { excludedSites: boolean; rule: boolean };
  /** Hosts the server refuses (422 for any body whose `excludedSites` contains one), like an IDNA mismatch. */
  refusedHosts: Set<string>;
  /** Items the server treats as invalid (422 when they are in a batch). */
  invalidIds: Set<string>;
  /** Largest accepted body in bytes (413 above). */
  maxBodyBytes: number;
  requests(method: string, path: string): LoggedRequest[];
}

function problem(status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title: 'Problem', status, code, ...extra }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const DEFAULT_SERVER_SETTINGS: ServerUserSettings = {
  engagementThreshold: 0.1,
  continuationTimeSec: 5,
  excludedSites: ['mail.google.com'],
  trackingPaused: true,
  archiveGeneration: 0,
  updatedAt: '2026-11-03T00:00:00Z',
};

export function createMockApi(): MockApi {
  const users = new Map<string, MockUser>();
  const failures: Array<{ failure: Failure; path?: string }> = [];
  const log: LoggedRequest[] = [];
  // The server sets `updatedAt = now()` on every settings change; a counter keeps it strictly increasing.
  let clock = Date.parse(DEFAULT_SERVER_SETTINGS.updatedAt);
  const touch = (s: ServerUserSettings): ServerUserSettings => ({ ...s, updatedAt: new Date((clock += 1000)).toISOString() });

  const user = (uid: string): MockUser => {
    let u = users.get(uid);
    if (!u) {
      u = { settings: { ...DEFAULT_SERVER_SETTINGS, excludedSites: [...DEFAULT_SERVER_SETTINGS.excludedSites] }, consent: null, items: new Map() };
      users.set(uid, u);
    }
    return u;
  };

  const api: MockApi = {
    log,
    tokens: new Map(),
    invalidIds: new Set(),
    refuseSettings: { excludedSites: false, rule: false },
    refusedHosts: new Set<string>(),
    maxBodyBytes: 5 * 1024 * 1024,
    user,
    failNext(failure, count = 1, path) {
      for (let i = 0; i < count; i++) failures.push({ failure, path });
    },
    requests: (method, path) => log.filter((r) => r.method === method && r.path === path),
    fetch: async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const method = (init?.method ?? 'GET').toUpperCase();
      const path = url.pathname;
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      const raw = typeof init?.body === 'string' ? init.body : undefined;
      log.push({ method, path, headers, body: raw === undefined ? undefined : JSON.parse(raw) });

      if (url.origin !== BASE_URL) throw new TypeError('Failed to fetch');

      const failIndex = failures.findIndex((f) => !f.path || f.path === path || f.path === `${method} ${path}`);
      if (failIndex >= 0) {
        const { failure } = failures.splice(failIndex, 1)[0]!;
        if (failure === 'network') throw new TypeError('Failed to fetch');
        if (failure.plain) return new Response('Bad gateway', { status: failure.status });
        return problem(failure.status, failure.code ?? 'INTERNAL', {}, failure.headers);
      }

      const token = headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      const uid = token ? api.tokens.get(token) : undefined;
      if (!uid) return problem(401, 'UNAUTHENTICATED');
      const u = user(uid);
      const body = raw === undefined ? undefined : JSON.parse(raw);
      const invalid = (schema: SchemaName) => {
        const errors = schemaErrors(schema, body);
        return errors ? problem(422, 'VALIDATION_FAILED', { errors }) : null;
      };

      const route = `${method} ${path}`;
      switch (route) {
        case 'GET /v1/settings':
          return json(u.settings);
        case 'PATCH /v1/settings': {
          const bad = invalid('UserSettingsUpdate');
          if (bad) return bad;
          const update = body as Partial<ServerUserSettings>;
          const refused =
            (update.excludedSites !== undefined &&
              (api.refuseSettings.excludedSites || update.excludedSites.some((h) => api.refusedHosts.has(h)))) ||
            ((update.engagementThreshold !== undefined || update.continuationTimeSec !== undefined) && api.refuseSettings.rule);
          if (refused) return problem(422, 'VALIDATION_FAILED', { errors: [{ location: 'body', message: 'refused' }] });
          // Like the server: hosts are normalized, a host the rule refuses is a 422, duplicates are dropped in order.
          let excludedSites = update.excludedSites;
          if (excludedSites) {
            const hosts: string[] = [];
            for (const entry of excludedSites) {
              const normalized = normalizeHost(entry);
              if ('error' in normalized) return problem(422, 'VALIDATION_FAILED', { errors: [{ location: 'body.excludedSites', message: 'invalid' }] });
              if (!hosts.includes(normalized.host)) hosts.push(normalized.host);
            }
            excludedSites = hosts;
          }
          u.settings = touch({ ...u.settings, ...update, ...(excludedSites ? { excludedSites } : {}) });
          return json(u.settings);
        }
        case 'GET /v1/consent':
          return json({ active: u.consent });
        case 'POST /v1/consent': {
          const bad = invalid('ConsentInput');
          if (bad) return bad;
          const input = body as Pick<ConsentRecord, 'consentVersion' | 'allowedTypes'>;
          u.consent = { ...input, givenAt: new Date().toISOString(), revokedAt: null };
          return json({ id: crypto.randomUUID(), ...u.consent }, 201);
        }
        case 'DELETE /v1/consent':
          if (u.consent) {
            u.consent = null;
            u.settings = touch({ ...u.settings, trackingPaused: true, archiveGeneration: u.settings.archiveGeneration + 1 });
          }
          return json(u.settings);
        case 'POST /v1/sync/items': {
          if ((raw?.length ?? 0) > api.maxBodyBytes) return problem(413, 'PAYLOAD_TOO_LARGE');
          const bad = invalid('UploadRequest');
          if (bad) return bad;
          const items = (body as { items: PendingItem[] }).items;
          const badIndex = items.findIndex((i) => api.invalidIds.has(i.clientItemId));
          if (badIndex >= 0) {
            return problem(422, 'VALIDATION_FAILED', { errors: [{ location: `body.items[${badIndex}]`, message: 'invalid' }] });
          }
          if (!u.consent) return problem(403, 'CONSENT_REQUIRED');
          if (u.settings.trackingPaused) return problem(409, 'TRACKING_PAUSED');
          const res: UploadResponse = { acceptedIds: [], rejected: [], archiveGeneration: u.settings.archiveGeneration };
          for (const item of items) {
            if (u.items.has(item.clientItemId)) res.acceptedIds.push(item.clientItemId);
            else if (item.archiveGeneration < u.settings.archiveGeneration) {
              res.rejected.push({ clientItemId: item.clientItemId, reason: 'STALE_GENERATION' });
            } else if (!u.consent.allowedTypes.includes(item.contentType)) {
              res.rejected.push({ clientItemId: item.clientItemId, reason: 'CONTENT_TYPE_NOT_ALLOWED' });
            } else {
              u.items.set(item.clientItemId, item);
              res.acceptedIds.push(item.clientItemId);
            }
          }
          return json(res);
        }
        default:
          return problem(404, 'NOT_FOUND');
      }
    },
  };
  return api;
}
