import { expect, test } from 'vitest';
import { ConfigError, parseApiBaseUrl } from './config';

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
