import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { signInAs } from '../test/helpers';
import { ICON_ON, ICON_PAUSED, refreshBadge, updateBadge } from './badge';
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

// ---- BAC-94 R-21: the icon follows the state ----

const originalSetIcon = browser.action.setIcon;
afterEach(() => {
  (browser.action as { setIcon: unknown }).setIcon = originalSetIcon;
});

function spyAll() {
  vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  const colour = vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  // The fake browser has no setIcon; give it one to watch.
  const setIcon = vi.fn().mockResolvedValue(undefined);
  (browser.action as { setIcon: unknown }).setIcon = setIcon;
  return { colour, setIcon };
}

test('BAC-94 R-21: tracking on shows the green icon and the brand badge colour', async () => {
  const { colour, setIcon } = spyAll();
  await updateBadge(false);
  expect(setIcon).toHaveBeenLastCalledWith({ path: ICON_ON });
  expect(colour).toHaveBeenCalledWith({ color: '#17694F' });
});

test('BAC-94 R-21: paused, no consent and signed out show the grey icon', async () => {
  const { setIcon } = spyAll();
  await updateBadge(true);
  expect(setIcon).toHaveBeenLastCalledWith({ path: ICON_PAUSED });

  await ConsentManager.requestOptIn(['VIDEO']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await refreshBadge();
  expect(setIcon).toHaveBeenLastCalledWith({ path: ICON_ON });

  await ExtensionStorage.setConsent({
    record: { consentVersion: 'old-version', allowedTypes: ['VIDEO'], givenAt: new Date().toISOString() },
    synced: true,
  });
  await refreshBadge();
  expect(setIcon).toHaveBeenLastCalledWith({ path: ICON_PAUSED });

  await ConsentManager.requestOptIn(['VIDEO']);
  await ExtensionStorage.updateSettings({ trackingPaused: false });
  await ExtensionStorage.setActiveAccount(null);
  await refreshBadge();
  expect(setIcon).toHaveBeenLastCalledWith({ path: ICON_PAUSED });
});

test('BAC-94 R-21: a failing setIcon never stops the badge text', async () => {
  const text = vi.spyOn(browser.action, 'setBadgeText').mockResolvedValue();
  vi.spyOn(browser.action, 'setBadgeBackgroundColor').mockResolvedValue();
  (browser.action as { setIcon: unknown }).setIcon = () => {
    throw new Error('no icon');
  };
  await expect(updateBadge(false)).resolves.toBeUndefined();
  expect(text).toHaveBeenCalledWith({ text: 'ON' });
});

test('BAC-94 R-20: the paths point at files that exist in public/', () => {
  for (const path of [...Object.values(ICON_ON), ...Object.values(ICON_PAUSED)]) {
    expect(existsSync(join(process.cwd(), 'public', path))).toBe(true);
  }
});
