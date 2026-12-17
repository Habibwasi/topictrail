import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { authDomainUrl, ConfigError, dashboardUrl, parseApiBaseUrl, parseOwnOrigins } from './config';

test('https URLs are accepted and lose a trailing slash', () => {
  expect(parseApiBaseUrl('https://api.topictrail.eu/', false)).toBe('https://api.topictrail.eu');
  expect(parseApiBaseUrl('https://api.topictrail.eu/base', false)).toBe('https://api.topictrail.eu/base');
});

test('plain http is refused, except localhost in a development build', () => {
  expect(() => parseApiBaseUrl('http://api.topictrail.eu', true)).toThrow(ConfigError);
  expect(() => parseApiBaseUrl('http://localhost:8000', false)).toThrow(ConfigError);
  expect(parseApiBaseUrl('http://localhost:8000', true)).toBe('http://localhost:8000');
  expect(parseApiBaseUrl('http://127.0.0.1:4010', true)).toBe('http://127.0.0.1:4010');
});

test('an unset or empty URL means "not configured", and garbage is refused', () => {
  expect(parseApiBaseUrl(undefined, false)).toBeNull();
  expect(parseApiBaseUrl('  ', true)).toBeNull();
  expect(() => parseApiBaseUrl('not a url', true)).toThrow(ConfigError);
  expect(() => parseApiBaseUrl('ftp://example.com', true)).toThrow(ConfigError);
});

// R-20: reading `import.meta.env` as a whole object makes Vite inline every WXT_*
// value into the bundle, including the dev-only test token. Read variables by name.
test('no source file reads import.meta.env as a whole object', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
    });
  const offenders = ['lib', 'entrypoints']
    .flatMap((dir) => files(join(process.cwd(), dir)))
    .filter((file) => /import\.meta\.env(?![.\w])/.test(readFileSync(file, 'utf-8')));
  expect(offenders).toEqual([]);
});

// BAC-49 Decision 10: the extension's own dashboard and API are never captured as articles.
test('own origins come from the API and dashboard URLs; unset or invalid values are skipped', () => {
  expect(parseOwnOrigins('https://api.topictrail.eu/v1', 'https://app.topictrail.eu/')).toEqual([
    'https://api.topictrail.eu',
    'https://app.topictrail.eu',
  ]);
  expect(parseOwnOrigins('http://127.0.0.1:8000', 'http://localhost:5173')).toEqual([
    'http://127.0.0.1:8000',
    'http://localhost:5173',
  ]);
  expect(parseOwnOrigins(undefined, '  ')).toEqual([]);
  expect(parseOwnOrigins('not a url', 'https://app.topictrail.eu')).toEqual(['https://app.topictrail.eu']);
});

// BAC-49 Decision 10: the Firebase auth domain (Firebase's second Hosting domain) is an own origin too.
test('the Firebase auth domain becomes an https origin', () => {
  expect(authDomainUrl('topictrail.firebaseapp.com')).toBe('https://topictrail.firebaseapp.com');
  expect(authDomainUrl(' https://topictrail.firebaseapp.com ')).toBe('https://topictrail.firebaseapp.com');
  expect(authDomainUrl(undefined)).toBeUndefined();
  expect(authDomainUrl('  ')).toBeUndefined();
  expect(
    parseOwnOrigins('https://topictrail.web.app', undefined, authDomainUrl('topictrail.firebaseapp.com')),
  ).toEqual(['https://topictrail.web.app', 'https://topictrail.firebaseapp.com']);
});

test('BAC-94 R-12: dashboardUrl keeps only http(s) addresses, and null when unset or invalid', () => {
  expect(dashboardUrl('https://topictrail.web.app')).toBe('https://topictrail.web.app/');
  expect(dashboardUrl(' http://localhost:5173/ ')).toBe('http://localhost:5173/');
  expect(dashboardUrl(undefined)).toBeNull();
  expect(dashboardUrl('  ')).toBeNull();
  expect(dashboardUrl('javascript:alert(1)')).toBeNull();
  expect(dashboardUrl('not a url')).toBeNull();
});
