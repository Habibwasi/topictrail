import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';
import type { CaptureFields } from '../../lib/types';
import App from './App';

const capture: CaptureFields = {
  platform: 'WEB',
  sourceUrl: 'https://example.com/a',
  title: 'A',
  contentType: 'ARTICLE',
  capturedAt: new Date().toISOString(),
  events: [
    { occurredAt: new Date().toISOString(), metric: 'DWELL', observedValue: 30, thresholdValue: 20, ruleVersion: 'dwell-v1' },
  ],
};

beforeEach(() => {
  fakeBrowser.reset();
});
afterEach(cleanup);

async function renderWithConsent(opts: { tracking?: boolean; pending?: number } = {}) {
  await ConsentManager.requestOptIn(['VIDEO']);
  if (opts.tracking) await ExtensionStorage.updateSettings({ trackingPaused: false });
  for (let i = 0; i < (opts.pending ?? 0); i++) await ExtensionStorage.savePending(capture);
  render(<App />);
  await screen.findByRole('switch');
}

test('no consent: consent screen only, no toggle', async () => {
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Agree' })).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('consent screen starts with nothing checked and Agree disabled', async () => {
  render(<App />);
  await screen.findByRole('button', { name: 'Agree' });
  const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
  expect(boxes).toHaveLength(2);
  expect(boxes.every((b) => !b.checked)).toBe(true);
  expect((screen.getByRole('button', { name: 'Agree' }) as HTMLButtonElement).disabled).toBe(true);
});

test('checking a type enables Agree, unchecking disables it again', async () => {
  const user = userEvent.setup();
  render(<App />);
  const agree = (await screen.findByRole('button', { name: 'Agree' })) as HTMLButtonElement;
  await user.click(screen.getByRole('checkbox', { name: 'Videos' }));
  expect(agree.disabled).toBe(false);
  await user.click(screen.getByRole('checkbox', { name: 'Videos' }));
  expect(agree.disabled).toBe(true);
});

test('Agree stores consent and shows the main screen with tracking off', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('checkbox', { name: 'Videos' }));
  await user.click(screen.getByRole('button', { name: 'Agree' }));
  const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(await ConsentManager.isAllowed('VIDEO')).toBe(true);
  expect(screen.getByText('Tracking is paused')).toBeTruthy();
});

test('switching the toggle on shows "Tracking is on" and saves it', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  await user.click(screen.getByRole('switch'));
  expect(await screen.findByText('Tracking is on')).toBeTruthy();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
});

test('a new mount with saved state still shows "Tracking is on"', async () => {
  await renderWithConsent({ tracking: true });
  cleanup();
  render(<App />);
  expect(await screen.findByText('Tracking is on')).toBeTruthy();
});

test('the status text is a polite live region and the toggle has a name', async () => {
  await renderWithConsent();
  expect(screen.getByText('Tracking is paused').getAttribute('aria-live')).toBe('polite');
  expect(screen.getByRole('switch', { name: /track what i watch and read/i })).toBeTruthy();
});

test('Withdraw consent shows the warning and changes nothing yet', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ tracking: true, pending: 3 });
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  expect(await screen.findByRole('button', { name: 'Withdraw and delete' })).toBeTruthy();
  expect(await ConsentManager.hasActiveConsent()).toBe(true);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
  expect(await ExtensionStorage.loadPending()).toHaveLength(3);
});

test('the warning shows the pending count, or says none are waiting', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ pending: 3 });
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  expect((await screen.findByText('3')).tagName).toBe('STRONG');
  cleanup();
  fakeBrowser.reset();
  await renderWithConsent();
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  expect(await screen.findByText(/No items are waiting/)).toBeTruthy();
});

test('Cancel returns to the main screen with nothing changed', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ tracking: true, pending: 2 });
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('switch')).toBeTruthy();
  expect(await ConsentManager.hasActiveConsent()).toBe(true);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
  expect(await ExtensionStorage.loadPending()).toHaveLength(2);
});

test('Withdraw and delete returns to consent, pauses tracking, empties the queue', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ tracking: true, pending: 2 });
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  await user.click(await screen.findByRole('button', { name: 'Withdraw and delete' }));
  expect(await screen.findByRole('button', { name: 'Agree' })).toBeTruthy();
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(await ExtensionStorage.loadPending()).toEqual([]);
});

test('Privacy settings opens the privacy page', async () => {
  const user = userEvent.setup();
  const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({} as never);
  await renderWithConsent();
  await user.click(screen.getByRole('button', { name: 'Privacy settings' }));
  expect(create).toHaveBeenCalledWith({ url: expect.stringContaining('privacy.html') });
});

test('renders nothing before storage has loaded', async () => {
  const { container } = render(<App />);
  expect(container.innerHTML).toBe('');
  await waitFor(() => expect(container.innerHTML).not.toBe(''));
});
