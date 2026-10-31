import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { updateBadge } from './badge';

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
