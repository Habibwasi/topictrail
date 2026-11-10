import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ExtensionStorage } from './extensionStorage';
import type { CaptureFields } from './types';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function capture(n = 0): CaptureFields {
  return {
    platform: 'WEB',
    sourceUrl: `https://example.com/${n}`,
    title: `Page ${n}`,
    contentType: 'ARTICLE',
    capturedAt: new Date(2026, 0, 1, 0, 0, n).toISOString(),
    events: [
      {
        occurredAt: new Date().toISOString(),
        metric: 'DWELL',
        observedValue: 30,
        thresholdValue: 20,
        ruleVersion: 'dwell-v1',
      },
    ],
  };
}

beforeEach(() => {
  fakeBrowser.reset();
});

test('fresh storage returns the default settings', async () => {
  const s = await ExtensionStorage.getSettings();
  expect(s.trackingPaused).toBe(true);
  expect(s.archiveGeneration).toBe(0);
  expect(s.engagementThreshold).toBe(0.1);
  expect(s.excludedSites).toEqual([]);
  expect(s.continuationTimeSec).toBe(5);
});

test('updateSettings merges and keeps the other fields', async () => {
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  const s = await ExtensionStorage.getSettings();
  expect(s.trackingPaused).toBe(false);
  expect(s.engagementThreshold).toBe(0.1);
});

test('savePending adds a UUID v4 id and the cached archiveGeneration', async () => {
  await ExtensionStorage.updateSettings({ archiveGeneration: 3 });
  const item = await ExtensionStorage.savePending(capture());
  expect(item.clientItemId).toMatch(UUID_V4);
  expect(item.archiveGeneration).toBe(3);
});

test('ids are unique and stable', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  expect(a.clientItemId).not.toBe(b.clientItemId);
  const loaded = await ExtensionStorage.loadPending();
  expect(loaded[0]!.clientItemId).toBe(a.clientItemId);
});

test('loadPending returns oldest first', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  const c = await ExtensionStorage.savePending(capture(3));
  const ids = (await ExtensionStorage.loadPending()).map((i) => i.clientItemId);
  expect(ids).toEqual([a.clientItemId, b.clientItemId, c.clientItemId]);
});

test('removeSent removes only the given ids and ignores unknown ones', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  const b = await ExtensionStorage.savePending(capture(2));
  await ExtensionStorage.removeSent([a.clientItemId, 'unknown']);
  expect((await ExtensionStorage.loadPending()).map((i) => i.clientItemId)).toEqual([b.clientItemId]);
  await ExtensionStorage.removeSent([]);
  expect(await ExtensionStorage.loadPending()).toHaveLength(1);
});

test('saving an already-queued clientItemId changes nothing', async () => {
  const a = await ExtensionStorage.savePending(capture(1));
  await ExtensionStorage.savePending({ ...capture(2), clientItemId: a.clientItemId });
  const queue = await ExtensionStorage.loadPending();
  expect(queue).toHaveLength(1);
  expect(queue[0]!.title).toBe('Page 1');
});

test('50 concurrent savePending calls all end up in the queue', async () => {
  await Promise.all(Array.from({ length: 50 }, (_, i) => ExtensionStorage.savePending(capture(i))));
  expect(await ExtensionStorage.loadPending()).toHaveLength(50);
});

test('concurrent savePending and removeSent lose nothing that should remain', async () => {
  const keep = await ExtensionStorage.savePending(capture(0));
  const drop = await ExtensionStorage.savePending(capture(1));
  await Promise.all([
    ExtensionStorage.removeSent([drop.clientItemId]),
    ...Array.from({ length: 10 }, (_, i) => ExtensionStorage.savePending(capture(i + 2))),
  ]);
  const ids = (await ExtensionStorage.loadPending()).map((i) => i.clientItemId);
  expect(ids).toHaveLength(11);
  expect(ids).toContain(keep.clientItemId);
  expect(ids).not.toContain(drop.clientItemId);
});

test('a saved item has the required UploadItem fields', async () => {
  const item = await ExtensionStorage.savePending(capture());
  for (const key of [
    'clientItemId',
    'archiveGeneration',
    'platform',
    'sourceUrl',
    'title',
    'contentType',
    'capturedAt',
    'events',
  ]) {
    expect(item).toHaveProperty(key);
  }
  expect(item.events.length).toBeGreaterThanOrEqual(1);
});

test('nothing calls fetch', async () => {
  const spy = vi.spyOn(globalThis, 'fetch');
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  const a = await ExtensionStorage.savePending(capture());
  await ExtensionStorage.removeSent([a.clientItemId]);
  await ExtensionStorage.clearPending();
  expect(spy).not.toHaveBeenCalled();
});
