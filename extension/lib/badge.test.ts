import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { refreshBadge, updateBadge } from './badge';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

test('updateBadge(false) sets the text ON', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  await updateBadge(false);
  expect(text).toHaveBeenCalledWith({ text: 'ON' });
});

test('updateBadge(true) clears the text', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  await updateBadge(true);
  expect(text).toHaveBeenCalledWith({ text: '' });
});

test('badge stays off without current consent even when the saved toggle is on', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: '' });
  await ExtensionStorage.setConsent({
    record: { consentVersion: 'old-version', allowedTypes: ['VIDEO'], givenAt: new Date().toISOString() },
    synced: true,
  });
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: '' });
});

test('badge shows on only after consent and a separate toggle choice', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  await ConsentManager.requestOptIn(['VIDEO']);
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: '' });
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: 'ON' });
});
