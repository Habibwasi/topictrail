import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import type { CaptureFields } from '../../lib/types';
import { ALICE, BOB, signInAs } from '../../test/helpers';
import App from './App';

// The service worker is replaced: sign-in requests act on storage directly.
vi.mock('../../lib/messages', () => ({ sendToBackground: vi.fn() }));
const send = vi.mocked(sendToBackground);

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

beforeEach(async () => {
  fakeBrowser.reset();
  send.mockReset();
  send.mockImplementation(async (request) => {
    if (request.type === 'sign-in') {
      await ExtensionStorage.setActiveAccount(ALICE);
      return { status: 'signed-in', account: ALICE };
    }
    return { ok: true } as never;
  });
  await signInAs(ALICE);
});
afterEach(cleanup);

async function renderWithConsent(opts: { tracking?: boolean; pending?: number } = {}) {
  await ConsentManager.requestOptIn(['VIDEO']);
  if (opts.tracking) await ExtensionStorage.updateSettings({ trackingPaused: false });
  for (let i = 0; i < (opts.pending ?? 0); i++) await ExtensionStorage.savePending(capture);
  render(<App />);
  await screen.findByRole('switch');
}

type User = ReturnType<typeof userEvent.setup>;

/** BAC-94 R-7: the email, Sign out (consent screen) and Withdraw consent live in the account menu. */
async function openAccountMenu(user: User) {
  await user.click(screen.getByRole('button', { name: 'Account menu' }));
}

/** The panel the account button controls. */
function menuPanel(): HTMLElement {
  const id = screen.getByRole('button', { name: 'Account menu' }).getAttribute('aria-controls') ?? '';
  return document.getElementById(id) as HTMLElement;
}

async function withdrawFromMenu(user: User) {
  await openAccountMenu(user);
  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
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
  expect(screen.getByText('Captures: videos')).toBeTruthy(); // only the allowed types (BAC-48 R-7)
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
  await withdrawFromMenu(user);
  expect(await screen.findByRole('button', { name: 'Withdraw and delete' })).toBeTruthy();
  expect(await ConsentManager.hasActiveConsent()).toBe(true);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
  expect(await ExtensionStorage.loadPending()).toHaveLength(3);
});

test('the warning shows the pending count, or says none are waiting', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ pending: 3 });
  await withdrawFromMenu(user);
  expect((await screen.findByText('3')).tagName).toBe('STRONG');
  cleanup();
  fakeBrowser.reset();
  await signInAs(ALICE);
  await renderWithConsent();
  await withdrawFromMenu(user);
  expect(await screen.findByText(/No items are waiting/)).toBeTruthy();
});

test('Cancel returns to the main screen with nothing changed', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ tracking: true, pending: 2 });
  await withdrawFromMenu(user);
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('switch')).toBeTruthy();
  expect(await ConsentManager.hasActiveConsent()).toBe(true);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(false);
  expect(await ExtensionStorage.loadPending()).toHaveLength(2);
});

test('Withdraw and delete returns to consent, pauses tracking, empties the queue', async () => {
  const user = userEvent.setup();
  await renderWithConsent({ tracking: true, pending: 2 });
  await withdrawFromMenu(user);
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

// ---- BAC-32: sign-in first (R-1, R-8) ----

test('signed out: only "Sign in with Google", no consent screen and no toggle', async () => {
  await ExtensionStorage.setActiveAccount(null);
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy();
  expect(screen.getByText('You are signed out.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Agree' })).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('signing in leads to the consent screen with the email and Sign out', async () => {
  const user = userEvent.setup();
  await ExtensionStorage.setActiveAccount(null);
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
  expect(await screen.findByRole('button', { name: 'Agree' })).toBeTruthy();
  await openAccountMenu(user);
  expect(screen.getByText(ALICE.email)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  expect(send).toHaveBeenCalledWith({ type: 'sign-in' });
});

test('a failed sign-in says so without details', async () => {
  const user = userEvent.setup();
  await ExtensionStorage.setActiveAccount(null);
  send.mockResolvedValueOnce({ status: 'error', reason: 'NOT_CONFIGURED' });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/not set up/);
});

test('after an expired session the sign-in screen explains it', async () => {
  await ExtensionStorage.setSignInNotice('SESSION_EXPIRED');
  await ExtensionStorage.setActiveAccount(null);
  render(<App />);
  expect((await screen.findByRole('status')).textContent).toMatch(/session has ended/);
});

test('after a refused sign-up the sign-in screen says the account is not allowed (BAC-42 R-19)', async () => {
  await ExtensionStorage.setSignInNotice('SIGNUP_CLOSED');
  await ExtensionStorage.setActiveAccount(null);
  render(<App />);
  expect((await screen.findByRole('status')).textContent).toMatch(/isn't allowed to use TopicTrail yet/);
});

test('the main screen shows the account, and Sign out asks the service worker', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  await openAccountMenu(user);
  expect(screen.getByText(ALICE.email)).toBeTruthy();
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(send).toHaveBeenCalledWith({ type: 'sign-out' });
});

test('opening the popup signed in asks for a sync', async () => {
  await renderWithConsent();
  // The request is sent from an effect, which may run just after the screen appears.
  await waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'sync-now' }));
});

test('turning tracking on marks the push and asks for a sync', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  send.mockClear();
  await user.click(screen.getByRole('switch'));
  await waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'sync-now' }));
  expect((await ExtensionStorage.getSyncState()).settingsDirty).toBe(true);
});

// ---- Switching accounts (R-7) ----

async function renderSwitchWarning() {
  await ExtensionStorage.setActiveAccount(null);
  await ExtensionStorage.setPendingSwitch({ account: BOB, previous: ALICE, waiting: 3 });
  render(<App />);
  return screen.findByRole('heading', { name: 'Switch account?' });
}

test('the switch warning names both accounts and the count, and focuses Keep them', async () => {
  await renderSwitchWarning();
  expect(screen.getAllByText(ALICE.email).length).toBeGreaterThan(0);
  expect(screen.getAllByText(BOB.email).length).toBeGreaterThan(0);
  expect(screen.getByText('3').tagName).toBe('STRONG');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep them' }));
});

test.each([
  ['Keep them', 'keep'],
  ['Delete them', 'delete'],
  ['Cancel', 'cancel'],
] as const)('%s sends the choice "%s"', async (label, choice) => {
  const user = userEvent.setup();
  await renderSwitchWarning();
  await user.click(screen.getByRole('button', { name: label }));
  expect(send).toHaveBeenCalledWith({ type: 'confirm-switch', choice });
});

// ---- Sync status and the "could not upload" list (R-14, R-15) ----

test('the sync status says how many items wait and why the last sync failed', async () => {
  await renderWithConsent({ pending: 2 });
  expect(screen.getByText('2 items are waiting to be uploaded.')).toBeTruthy();
  await ExtensionStorage.forAccount(ALICE.uid).updateSyncState({ lastError: 'NETWORK' });
  expect(await screen.findByText(/Cannot reach TopicTrail/)).toBeTruthy();
});

test('items that could not be uploaded are listed and can be deleted one by one or all', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  const store = ExtensionStorage.forAccount(ALICE.uid);
  const a = await store.savePending({ ...capture, title: 'First', sourceUrl: 'https://one.example/a' });
  const b = await store.savePending({ ...capture, title: 'Second' });
  const c = await store.savePending({ ...capture, title: 'Third' });
  await store.moveToFailed([a.clientItemId, b.clientItemId, c.clientItemId]);
  expect(await screen.findByRole('heading', { name: 'Could not upload (3)' })).toBeTruthy();
  expect(screen.getByText(/First \(one\.example\)/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Delete "First"' }));
  expect(await screen.findByRole('heading', { name: 'Could not upload (2)' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Delete all' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: /Could not upload/ })).toBeNull());
  expect(await store.loadFailed()).toEqual([]);
});

// ---- BAC-94: header, account menu, status card, footer ----

test('BAC-94 R-6, R-7: the account menu opens, names the account and holds the account actions', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  const button = screen.getByRole('button', { name: 'Account menu' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(ALICE.email)).toBeNull();
  await user.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Signed in as')).toBeTruthy();
  expect(screen.getByText(ALICE.email)).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Privacy settings' })).toHaveLength(2); // menu and footer
  expect(screen.getByRole('button', { name: 'Withdraw consent' })).toBeTruthy();
});

test('BAC-94 R-7: Escape closes the menu and focuses the account button; a click outside closes it', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  const button = screen.getByRole('button', { name: 'Account menu' });
  await user.click(button);
  await user.keyboard('{Escape}');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull();
  expect(document.activeElement).toBe(button);
  await user.click(button);
  await user.click(screen.getByText('Tracking is paused'));
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull();
});

test('BAC-94 R-7: tabbing out of the open menu closes it, so it never covers the focused control', async () => {
  const user = userEvent.setup();
  await renderWithConsent();
  const button = screen.getByRole('button', { name: 'Account menu' });
  await user.click(button);
  await user.tab(); // Privacy settings
  await user.tab(); // Sign out
  await user.tab(); // Withdraw consent
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Withdraw consent' }));
  expect(button.getAttribute('aria-expanded')).toBe('true');
  await user.tab(); // out of the menu
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull();
});

test('BAC-94 R-7: Sign out and Privacy settings in the menu do what the footer buttons do', async () => {
  const user = userEvent.setup();
  const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({} as never);
  await renderWithConsent();
  await openAccountMenu(user);
  await user.click(within(menuPanel()).getByRole('button', { name: 'Privacy settings' }));
  expect(create).toHaveBeenCalledWith({ url: expect.stringContaining('privacy.html') });
  await openAccountMenu(user);
  await user.click(within(menuPanel()).getByRole('button', { name: 'Sign out' }));
  expect(send).toHaveBeenCalledWith({ type: 'sign-out' });
  create.mockRestore();
});

test('BAC-94 R-7: the consent screen menu has no Withdraw consent, since there is no consent yet', async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole('button', { name: 'Agree' });
  await openAccountMenu(user);
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull();
});

test('BAC-94 R-4: the main screen has exactly one h1, the wordmark', async () => {
  await renderWithConsent();
  const h1s = screen.getAllByRole('heading', { level: 1 });
  expect(h1s.map((h) => h.textContent)).toEqual(['TopicTrail']);
});

test('BAC-94 R-9: with an upload problem the waiting sentence is bold and the problem follows', async () => {
  await renderWithConsent({ pending: 2 });
  await ExtensionStorage.forAccount(ALICE.uid).updateSyncState({ lastError: 'NETWORK' });
  const problem = await screen.findByText('Cannot reach TopicTrail. Will try again.');
  expect(screen.getByText('2 items are waiting to be uploaded.').tagName).toBe('STRONG');
  expect(problem.closest('[aria-live="polite"]')).toBeTruthy();
});

test('BAC-94 R-11: the could-not-upload list is an open details element with its h2', async () => {
  await renderWithConsent();
  const store = ExtensionStorage.forAccount(ALICE.uid);
  const a = await store.savePending({ ...capture, title: 'First' });
  await store.moveToFailed([a.clientItemId]);
  const heading = await screen.findByRole('heading', { name: 'Could not upload (1)', level: 2 });
  const details = heading.closest('details') as HTMLDetailsElement;
  expect(details.open).toBe(true);
});

test('BAC-94 R-12: no dashboard address in the build means no Open my library button', async () => {
  await renderWithConsent();
  expect(screen.queryByRole('button', { name: 'Open my library' })).toBeNull();
});

// ---- BAC-94 PR 2: sign-in, consent, switch account, withdraw ----

test('BAC-94 R-13: signed out shows the new title, the three steps and no account button', async () => {
  await ExtensionStorage.setActiveAccount(null);
  render(<App />);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Your trail of videos and pages, sorted by topic.' }),
  ).toBeTruthy();
  const steps = screen.getAllByRole('listitem').map((li) => li.textContent);
  expect(steps).toEqual(['Sign in with Google', 'Choose what may be captured', "Turn tracking on when you're ready"]);
  expect(screen.getByText('TopicTrail captures nothing until all three are done.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Account menu' })).toBeNull();
});

test('BAC-94 R-14: each consent checkbox keeps its name and is described by its card text', async () => {
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: 'What may TopicTrail capture?' });
  const described = (name: string) => {
    const box = screen.getByRole('checkbox', { name });
    const id = box.getAttribute('aria-describedby') ?? '';
    return document.getElementById(id)?.textContent;
  };
  expect(described('Videos')).toBe('YouTube videos you watch');
  expect(described('Articles and web pages')).toBe('Pages you read for a while');
});

test('BAC-94 R-15: the switch warning and the withdraw warning are alertdialogs with an h1', async () => {
  const user = userEvent.setup();
  await renderSwitchWarning();
  expect(screen.getByRole('alertdialog', { name: 'Switch account?' })).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  cleanup();
  fakeBrowser.reset();
  await signInAs(ALICE);
  await renderWithConsent();
  await withdrawFromMenu(user);
  expect(await screen.findByRole('alertdialog', { name: 'Withdraw consent?' })).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Withdraw consent?']);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
});
