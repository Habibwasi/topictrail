import { afterEach, expect, test } from 'vitest';
import config, { apiHostPermission } from './wxt.config';

// The config's `manifest` option is what WXT merges into the generated manifest.
// WXT always writes manifest_version 3 for Chrome MV3 builds (default for Chrome).
type Manifest = Record<string, unknown>;
const manifestFn = (config as { manifest: () => Manifest }).manifest;
const saved = { ...process.env };

afterEach(() => {
  process.env = { ...saved };
});

function manifestWith(env: Record<string, string>): Manifest {
  process.env = { ...saved, ...env };
  if (!('WXT_API_BASE_URL' in env)) delete process.env.WXT_API_BASE_URL;
  if (!('WXT_EXTENSION_KEY' in env)) delete process.env.WXT_EXTENSION_KEY;
  return manifestFn();
}

// BAC-48 R-29 adds activeTab ("Don't capture <host>") and notifications (reminders).
test('permissions are exactly storage, identity, alarms, activeTab and notifications', () => {
  expect(manifestWith({}).permissions).toEqual(['storage', 'identity', 'alarms', 'activeTab', 'notifications']);
});

test('the only host permission is the API origin', () => {
  expect(manifestWith({}).host_permissions).toBeUndefined();
  expect(manifestWith({ WXT_API_BASE_URL: 'https://api.topictrail.eu/v0' }).host_permissions).toEqual([
    'https://api.topictrail.eu/*',
  ]);
  expect(apiHostPermission('not a url')).toBeNull();
});

test('no tabs or scripting permission; no content scripts declared in the config', () => {
  const m = manifestWith({ WXT_API_BASE_URL: 'https://api.topictrail.eu' });
  expect(m.permissions).not.toContain('tabs');
  expect(m.permissions).not.toContain('scripting');
  expect(m.content_scripts).toBeUndefined();
});

// BAC-8 R-17 and BAC-49 R-21: WXT adds content scripts from entrypoints; the video one is
// for www.youtube.com, the article one covers http(s) pages except YouTube, top frame only.
test('content scripts: YouTube watch pages and articles everywhere else', async () => {
  const entries = import.meta.glob('./entrypoints/*.content.ts');
  expect(Object.keys(entries).sort()).toEqual([
    './entrypoints/article.content.ts',
    './entrypoints/youtube.content.ts',
  ]);
  const youtube = (await import('./entrypoints/youtube.content')).default as { matches: string[] };
  expect(youtube.matches).toEqual(['https://www.youtube.com/*']);
  const article = (await import('./entrypoints/article.content')).default as {
    matches: string[];
    excludeMatches: string[];
    allFrames: boolean;
    runAt: string;
  };
  expect(article.matches).toEqual(['http://*/*', 'https://*/*']);
  expect(article.excludeMatches).toEqual(['*://*.youtube.com/*']);
  expect(article.allFrames).toBe(false);
  expect(article.runAt).toBe('document_idle');
});

// BAC-49 R-5: no capture in incognito, in the manifest and enforced in the background.
test('incognito is not allowed', () => {
  expect(manifestWith({}).incognito).toBe('not_allowed');
});

test('a key from the environment fixes the extension ID', () => {
  expect(manifestWith({}).key).toBeUndefined();
  expect(manifestWith({ WXT_EXTENSION_KEY: 'MIIBIjAN' }).key).toBe('MIIBIjAN');
});

test('manifest version is not overridden to 2', () => {
  expect(manifestWith({}).manifest_version ?? 3).toBe(3);
});
