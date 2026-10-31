import { expect, test } from 'vitest';
import config from './wxt.config';

// The config's `manifest` option is what WXT merges into the generated manifest.
// WXT always writes manifest_version 3 for Chrome MV3 builds (default for Chrome).
const manifest = (config as { manifest: Record<string, unknown> }).manifest;

test('permissions are exactly ["storage"]', () => {
  expect(manifest.permissions).toEqual(['storage']);
});

test('no host permissions and no content scripts', () => {
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.content_scripts).toBeUndefined();
});

test('manifest version is not overridden to 2', () => {
  expect(manifest.manifest_version ?? 3).toBe(3);
});
