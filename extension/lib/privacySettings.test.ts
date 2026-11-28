import { expect, test, vi } from 'vitest';
import {
  scopeWords,
  applySiteChanges,
  coveredBy,
  DEFAULT_EXCLUDED_SITES,
  effectiveRule,
  normalizeHost,
  popupHost,
  RULE_BOUNDS,
} from './privacySettings';

// Same inputs as dashboard/src/privacy.test.ts and server/tests/test_sync_urls.py (BAC-48 R-9).
test.each([
  [' MyBank.COM. ', 'mybank.com'],
  ['https://user:pw@Example.com:8443/a?b#c', 'example.com'],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['sub.example.co.uk', 'sub.example.co.uk'],
  ['example.com:8443', 'example.com'],
  ['http://example.com/path', 'example.com'],
])('normalizeHost(%j) gives %s', (input, host) => {
  expect(normalizeHost(input)).toEqual({ host });
});

test.each([
  '',
  '   ',
  'mailto:x@bank.com',
  'user@bank.com',
  'ftp://example.com',
  'javascript:alert(1)',
  '-bad.com',
  'a b.com',
  `${'a'.repeat(64)}.com`,
  `${'a.'.repeat(126)}com`,
])('normalizeHost(%j) is refused', (input) => {
  expect(normalizeHost(input)).toEqual({ error: 'invalid' });
});

test('normalizeHost accepts the longest allowed host and refuses one character more', () => {
  const label = 'a'.repeat(63);
  const ok = `${label}.${label}.${label}.${'b'.repeat(61)}`; // 63*3 + 3 dots + 61 = 253
  expect(ok).toHaveLength(253);
  expect(normalizeHost(ok)).toEqual({ host: ok });
  expect(normalizeHost(`${ok}b`)).toEqual({ error: 'invalid' });
});

const OWN = ['https://topictrail.web.app'];

test.each([
  ['https://www.Bank.com./login', 'bank.com'],
  ['https://www.www.x.com/', 'www.x.com'],
  ['https://news.bbc.co.uk/a', 'news.bbc.co.uk'],
  ['http://bank.com/', 'bank.com'],
])('popupHost(%j) gives %s', (url, host) => {
  expect(popupHost(url, OWN)).toBe(host);
});

test.each([
  'chrome://extensions',
  'file:///x',
  'about:blank',
  'ftp://example.com/',
  'https://topictrail.web.app/privacy',
  'not a url',
  undefined,
  '',
])('popupHost(%j) gives null', (url) => {
  expect(popupHost(url, OWN)).toBeNull();
});

test('popupHost uses the extension own origins by default', () => {
  vi.stubEnv('WXT_DASHBOARD_URL', 'https://dash.example.test');
  expect(popupHost('https://dash.example.test/x')).toBeNull();
  expect(popupHost('https://www.other.test/x')).toBe('other.test');
  vi.unstubAllEnvs();
});

test('coveredBy finds the listed entry that equals the host or is a parent of it', () => {
  expect(coveredBy('news.example.com', ['example.com'])).toBe('example.com');
  expect(coveredBy('example.com', ['x.com', 'example.com'])).toBe('example.com');
  expect(coveredBy('badexample.com', ['example.com'])).toBeNull();
  expect(coveredBy('example.com', ['news.example.com'])).toBeNull();
  expect(coveredBy('example.com', [])).toBeNull();
});

test('coveredBy follows the same rule as isUrlAllowed for padded and upper-case entries', () => {
  expect(coveredBy('a.example.com', [' .Example.COM. '])).toBe(' .Example.COM. ');
});

test('applySiteChanges replays the changes in order and keeps the server order', () => {
  expect(
    applySiteChanges(
      ['a.com', 'b.com'],
      [
        { op: 'add', host: 'c.com' },
        { op: 'remove', host: 'a.com' },
        { op: 'add', host: 'a.com' },
      ],
    ),
  ).toEqual(['b.com', 'c.com', 'a.com']);
});

test('applySiteChanges: adding a listed host or removing a missing one changes nothing', () => {
  const list = ['a.com', 'b.com'];
  expect(applySiteChanges(list, [{ op: 'add', host: 'a.com' }, { op: 'remove', host: 'z.com' }])).toEqual(['a.com', 'b.com']);
  expect(list).toEqual(['a.com', 'b.com']); // input not modified
});

test('applySiteChanges: the last change for a host wins', () => {
  expect(applySiteChanges(['a.com'], [{ op: 'remove', host: 'a.com' }])).toEqual([]);
  expect(applySiteChanges([], [{ op: 'add', host: 'a.com' }, { op: 'remove', host: 'a.com' }])).toEqual([]);
});

test('effectiveRule raises a weak stored rule to the BAC-7 minimum', () => {
  expect(effectiveRule({ engagementThreshold: 0, continuationTimeSec: 0 })).toEqual({ threshold: 0.1, continuationTimeSec: 5 });
  expect(effectiveRule({ engagementThreshold: -1, continuationTimeSec: -3 })).toEqual({ threshold: 0.1, continuationTimeSec: 5 });
  expect(effectiveRule({ engagementThreshold: Number.NaN, continuationTimeSec: Number.NaN })).toEqual({
    threshold: 0.1,
    continuationTimeSec: 5,
  });
});

test('effectiveRule keeps stored values at or above the minimum', () => {
  expect(effectiveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 })).toEqual({ threshold: 0.5, continuationTimeSec: 30 });
  expect(effectiveRule({ engagementThreshold: 1, continuationTimeSec: 3600 })).toEqual({ threshold: 1, continuationTimeSec: 3600 });
});

test('RULE_BOUNDS pins the BAC-7 values', () => {
  expect(RULE_BOUNDS).toEqual({
    threshold: { min: 0.1, max: 1, step: 0.05 },
    continuationTimeSec: { min: 5, max: 120, step: 1 },
  });
});

test('DEFAULT_EXCLUDED_SITES holds only normalized hosts', () => {
  expect(DEFAULT_EXCLUDED_SITES).toContain('mail.google.com');
  for (const site of DEFAULT_EXCLUDED_SITES) expect(normalizeHost(site)).toEqual({ host: site });
});

test('R-7: scopeWords names only the allowed types, in a fixed order', () => {
  expect(scopeWords(['ARTICLE', 'VIDEO'])).toBe('videos and web pages');
  expect(scopeWords(['VIDEO'])).toBe('videos');
  expect(scopeWords(['ARTICLE'])).toBe('web pages');
});
