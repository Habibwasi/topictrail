// Pure rules for the privacy settings (BAC-48 R-9, R-10, R-15, R-16, R-19, R-20): no storage,
// no browser API, no React. `normalizeHost` is a copy of `normalizeHost` in
// dashboard/src/privacy.ts, because the two packages share no code; both test files use the
// same inputs, so drift shows up in either.
import { ownOrigins } from './config';
import { CONTENT_TYPES, type ContentType, type SiteChange, type UserSettings } from './types';

// Copied from the `UserSettings.excludedSites` default in docs/design/api/openapi.yaml.
// Only used to label a site "Excluded by default" (R-8).
export const DEFAULT_EXCLUDED_SITES: readonly string[] = [
  'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'mail.yahoo.com', 'mail.proton.me',
  'danskebank.dk', 'nordea.dk', 'jyskebank.dk', 'sydbank.dk', 'nykredit.dk', 'lunar.app', 'mobilepay.dk', 'paypal.com',
  'mitid.dk', 'borger.dk', 'e-boks.dk', 'mit.dk', 'skat.dk', 'sundhed.dk',
  'accounts.google.com', 'myaccount.google.com', 'vault.bitwarden.com', 'my.1password.com',
];

/** The most excluded sites the account may hold. */
export const MAX_EXCLUDED_SITES = 500;

/** The lowest values capture ever uses are the BAC-7 values (R-15, R-16, Decision 7). */
export const RULE_BOUNDS = {
  threshold: { min: 0.1, max: 1, step: 0.05 },
  continuationTimeSec: { min: 5, max: 120, step: 1 },
} as const;

// Same label rule as `_LABEL` in server/app/sync/urls.py.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** R-9: the server's `normalize_host` rule, applied to a host or a URL typed by the user. */
export function normalizeHost(input: string): { host: string } | { error: 'invalid' } {
  const trimmed = input.trim();
  if (!trimmed) return { error: 'invalid' };
  // Scheme detection is the literal `://`, so `example.com:8443` is a host and port.
  // Without a scheme an `@` is refused: `user@bank.com` or `mailto:x@bank.com` is not `bank.com`.
  const isUrl = trimmed.includes('://');
  if (!isUrl && trimmed.includes('@')) return { error: 'invalid' };
  let url: URL;
  try {
    url = new URL(isUrl ? trimmed : `http://${trimmed}`);
  } catch {
    return { error: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'invalid' };
  // URL gives a lower-case ASCII host without credentials, port, path, query or fragment.
  const host = url.hostname.replace(/\.+$/, '');
  if (!host || host.length > 253 || !host.split('.').every((label) => LABEL.test(label))) return { error: 'invalid' };
  return { host };
}

/**
 * R-10, Decision 5: the host the popup would exclude for the active tab's address: `http` or
 * `https` only, lower case, trailing dot and one leading `www.` removed. Null for any other
 * scheme and for the extension's own origins.
 */
export function popupHost(url: string | undefined, own: readonly string[] = ownOrigins()): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (own.includes(parsed.origin)) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  // Only a host the add rule (and the server) accepts, so the click can't fail: not `[::1]`, not `my_host`.
  const normalized = normalizeHost(host);
  return 'host' in normalized ? normalized.host : null;
}

/** The listed entry equal to `host` or a parent of it, else null: the subdomain rule of `isUrlAllowed` (R-9, R-10). */
export function coveredBy(host: string, list: readonly string[]): string | null {
  const h = host.toLowerCase();
  for (const site of list) {
    const s = site.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (s && (h === s || h.endsWith(`.${s}`))) return site;
  }
  return null;
}

/** Replays `changes` in order on a copy of `serverList`; the server's order is kept (R-19, R-20). */
export function applySiteChanges(serverList: readonly string[], changes: readonly SiteChange[]): string[] {
  let list = [...serverList];
  for (const { op, host } of changes) {
    if (op === 'add') {
      if (!list.includes(host)) list.push(host);
    } else {
      list = list.filter((h) => h !== host);
    }
  }
  return list;
}

const atLeast = (value: number, min: number) => (Number.isNaN(value) ? min : Math.max(value, min));

/** The rule capture uses: never weaker than BAC-7, a stricter stored value is kept (R-16). */
export function effectiveRule(settings: Pick<UserSettings, 'engagementThreshold' | 'continuationTimeSec'>): {
  threshold: number;
  continuationTimeSec: number;
} {
  return {
    threshold: atLeast(settings.engagementThreshold, RULE_BOUNDS.threshold.min),
    continuationTimeSec: atLeast(settings.continuationTimeSec, RULE_BOUNDS.continuationTimeSec.min),
  };
}

const SCOPE_WORDS: Record<ContentType, string> = { VIDEO: 'videos', ARTICLE: 'web pages' };

/** The allowed types in words, in a fixed order: "videos and web pages" (BAC-48 R-7). */
export function scopeWords(types: readonly ContentType[]): string {
  return CONTENT_TYPES.filter((t) => types.includes(t))
    .map((t) => SCOPE_WORDS[t])
    .join(' and ');
}
