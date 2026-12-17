import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage, NotSignedInError } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import { ALICE, capture, signInAs } from '../../test/helpers';
import App from './App';

vi.mock('../../lib/messages', () => ({ sendToBackground: vi.fn(async () => ({ ok: true })) }));

let query: ReturnType<typeof vi.spyOn>;
const activeTab = (url: string | undefined) => query.mockResolvedValue([{ url } as never]);

beforeEach(async () => {
  fakeBrowser.reset();
  vi.mocked(sendToBackground).mockClear();
  query = vi.spyOn(browser.tabs, 'query');
  await signInAs(ALICE);
  await ConsentManager.requestOptIn(['ARTICLE']);
});
afterEach(cleanup);

test('R-10, R-11: one click excludes the tab host, deletes its queued items and says so; no dialog', async () => {
  activeTab('https://www.bank.com/x');
  await ExtensionStorage.savePending({ ...capture(1), sourceUrl: 'https://bank.com/a' });
  await ExtensionStorage.savePending({ ...capture(2), sourceUrl: 'https://other.com/b' });
  render(<App />);
  await userEvent.setup().click(await screen.findByRole('button', { name: "Don't capture bank.com" }));
  expect(
    await screen.findByText(
      'bank.com is excluded. Manage sites in Privacy settings. 1 item from bank.com waiting on this device was deleted. Items already in your account stay there. Delete them in the dashboard.',
    ),
  ).toBeTruthy();
  expect((await ExtensionStorage.getSettings()).excludedSites).toContain('bank.com');
  expect((await ExtensionStorage.loadPending()).map((i) => i.sourceUrl)).toEqual(['https://other.com/b']);
  expect(sendToBackground).toHaveBeenCalledWith({ type: 'sync-now' });
});

test('R-10: a covered host shows "<host> is excluded." and no button', async () => {
  activeTab('https://news.example.com/a');
  await ExtensionStorage.forAccount(ALICE.uid).excludeSite('example.com');
  render(<App />);
  expect(await screen.findByText('news.example.com is excluded.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Don't capture/ })).toBeNull();
});

test.each([['chrome://newtab'], [undefined], ['http://[::1]/x'], ['https://my_host.example/']])('R-10: no button for %s', async (url) => {
  activeTab(url);
  render(<App />);
  await screen.findByRole('switch');
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole('button', { name: /Don't capture/ })).toBeNull();
});

test('R-10, R-30: the tab is queried once, on mount, and its address is never stored', async () => {
  activeTab('https://www.bank.com/secret-path?q=1');
  render(<App />);
  await screen.findByRole('button', { name: "Don't capture bank.com" });
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
  expect(JSON.stringify(await fakeBrowser.storage.local.get())).not.toContain('secret-path');
});

test('R-9, R-10: at 500 excluded sites the button is replaced by the reason', async () => {
  activeTab('https://bank.com/x');
  await ExtensionStorage.forAccount(ALICE.uid).applyServerSettings({
    ...(await ExtensionStorage.getSettings()),
    excludedSites: Array.from({ length: 500 }, (_, i) => `site${i}.com`),
  });
  render(<App />);
  expect(await screen.findByText(/You have 500 excluded sites/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Don't capture/ })).toBeNull();
});

test('R-3: a refused write after an account switch is shown, not swallowed', async () => {
  activeTab('https://bank.com/x');
  render(<App />);
  const button = await screen.findByRole('button', { name: "Don't capture bank.com" });
  vi.spyOn(ExtensionStorage, 'forAccount').mockReturnValue({
    excludeSite: () => Promise.reject(new NotSignedInError()),
  } as never);
  vi.mocked(sendToBackground).mockClear(); // the popup syncs when it opens
  await userEvent.setup().click(button);
  expect((await screen.findByRole('alert')).textContent).toBe('You switched accounts. Nothing was changed.');
  expect(sendToBackground).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test('BAC-94 R-10: the card names the host, with a sub-line that follows the tracking state', async () => {
  activeTab('https://www.bank.com/x');
  render(<App />);
  await screen.findByRole('button', { name: "Don't capture bank.com" });
  expect(screen.getByRole('heading', { name: 'This site' })).toBeTruthy();
  expect(screen.getByText('bank.com')).toBeTruthy();
  expect(screen.getByText('Tracking is paused.')).toBeTruthy();
  await userEvent.setup().click(screen.getByRole('switch'));
  expect(await screen.findByText('May be captured while tracking is on.')).toBeTruthy();
});
