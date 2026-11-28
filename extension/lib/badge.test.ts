import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { signInAs } from '../test/helpers';
import { refreshBadge, updateBadge } from './badge';
import { ConsentManager } from './consentManager';
import { ExtensionStorage } from './extensionStorage';

beforeEach(async () => {
  fakeBrowser.reset();
  await signInAs();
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

test('badge is off while signed out, whatever the account saved', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  await ConsentManager.requestOptIn(['VIDEO']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: 'ON' });
  await ExtensionStorage.setActiveAccount(null);
  await refreshBadge();
  expect(text).toHaveBeenLastCalledWith({ text: '' });
});

test('R-7: the tooltip names the state and the scope', async () => {
  vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  const title = vi.spyOn(browser.action, 'setTitle').mockResolvedValue();
  await refreshBadge();
  expect(title).toHaveBeenLastCalledWith({ title: 'TopicTrail: no consent' });
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  await refreshBadge();
  expect(title).toHaveBeenLastCalledWith({ title: 'TopicTrail: tracking paused' });
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await refreshBadge();
  expect(title).toHaveBeenLastCalledWith({ title: 'TopicTrail: tracking on (videos and web pages)' });
  await ExtensionStorage.setActiveAccount(null);
  await refreshBadge();
  expect(title).toHaveBeenLastCalledWith({ title: 'TopicTrail: no consent' });
});
