import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ConsentManager } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import { capture, ALICE, BOB, signInAs } from '../../test/helpers';
import PrivacyPage from './PrivacyPage';

vi.mock('../../lib/messages', () => ({ sendToBackground: vi.fn() }));
const send = vi.mocked(sendToBackground);

const exportFlag = vi.hoisted(() => ({ value: false }));
vi.mock('../../lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/config')>()),
  get DASHBOARD_EXPORT_AVAILABLE() {
    return exportFlag.value;
  },
}));

const alice = () => ExtensionStorage.forAccount(ALICE.uid);

async function giveConsent(tracking = false) {
  await ConsentManager.requestOptIn(['VIDEO', 'ARTICLE']);
  if (tracking) await ExtensionStorage.updateSettings({ trackingPaused: false });
}

beforeEach(async () => {
  fakeBrowser.reset();
  send.mockReset();
  send.mockResolvedValue({ ok: true } as never);
  exportFlag.value = false;
  vi.unstubAllEnvs();
  await signInAs(ALICE);
});
afterEach(cleanup);

test('signed out shows only the sign-in sentence; nothing is rendered before storage is read', async () => {
  await ExtensionStorage.setActiveAccount(null);
  const { container } = render(<PrivacyPage />);
  expect(container.innerHTML).toBe('');
  expect(await screen.findByText('Sign in from the TopicTrail button in the toolbar.')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Tracking' })).toBeNull();
});

test('six sections in order, with named controls', async () => {
  await giveConsent(true);
  render(<PrivacyPage />);
  await screen.findByRole('heading', { name: 'Tracking' });
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(headings).toEqual([
    'Tracking',
    'What TopicTrail may capture',
    'Excluded sites',
    'When a video counts',
    'Reminders',
    'Your data in your account',
  ]);
  for (const name of [
    /track what i watch and read/i,
    /add a site/i,
    /share of the video watched/i,
    /minimum watching time/i,
    /remind me/i,
  ]) {
    expect(screen.getByLabelText(name)).toBeTruthy();
  }
  for (const name of ['Withdraw consent', 'Add site', 'Save', 'Back to defaults']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
  expect(screen.getByRole('status')).toBeTruthy();
  expect(screen.getByText(ALICE.email)).toBeTruthy();
});

test('the tracking switch pauses, asks for a sync and says so; no consent means no switch', async () => {
  const user = userEvent.setup();
  await giveConsent(true);
  render(<PrivacyPage />);
  await user.click(await screen.findByRole('switch', { name: /track what i watch and read/i }));
  await waitFor(async () => expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true));
  expect(
    await screen.findByText(
      /Paused\. Nothing new is captured\. Items already waiting stay on this device until you resume\./,
    ),
  ).toBeTruthy();
  expect(send).toHaveBeenCalledWith({ type: 'sync-now' });
  cleanup();

  fakeBrowser.reset();
  await signInAs(ALICE);
  render(<PrivacyPage />);
  expect(await screen.findByText('Nothing is captured. Give consent in the TopicTrail popup to start.')).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Withdraw consent' })).toBeNull();
});

test('consent scope shows the types and date; withdrawing warns first, Cancel is focused', async () => {
  const user = userEvent.setup();
  await giveConsent(true);
  await alice().savePending(capture(1));
  await alice().savePending(capture(2));
  await alice().savePending(capture(3));
  await alice().moveToFailed([(await alice().loadPending())[2]!.clientItemId]); // failed items are deleted too
  render(<PrivacyPage />);
  expect(await screen.findByText('Videos')).toBeTruthy();
  expect(screen.getByText('Articles and web pages')).toBeTruthy();
  expect(screen.getByText(/Consent given on /)).toBeTruthy();
  expect(
    screen.getByText('Only while tracking is on, and never on excluded sites or pages listed below.'),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  const cancel = await screen.findByRole('button', { name: 'Cancel' });
  expect(document.activeElement).toBe(cancel);
  expect((await screen.findByText('3')).tagName).toBe('STRONG');

  // A capture while the warning is open: the number follows it.
  await alice().savePending(capture(4));
  expect((await screen.findByText('4')).tagName).toBe('STRONG');

  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Withdraw consent' })));
  expect(await ConsentManager.hasActiveConsent()).toBe(true);
  expect(await ExtensionStorage.loadPending()).toHaveLength(3);

  await user.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  await user.click(await screen.findByRole('button', { name: 'Withdraw and delete' }));
  await waitFor(async () => expect(await ConsentManager.hasActiveConsent()).toBe(false));
  expect(await ExtensionStorage.loadPending()).toEqual([]);
  expect(await ExtensionStorage.loadFailed()).toEqual([]);
  expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
  expect(await screen.findByText(/No consent is active/)).toBeTruthy();
});

test('adding a URL excludes its bare host without a dialog, deletes waiting items and says where to delete the rest', async () => {
  const user = userEvent.setup();
  await giveConsent(true);
  await alice().savePending({ ...capture(1), sourceUrl: 'https://bank.com/a' });
  await alice().savePending({
    ...capture(2),
    sourceUrl: 'https://www.bank.com/b',
  });
  await alice().savePending(capture(3));
  render(<PrivacyPage />);
  await user.type(await screen.findByLabelText(/add a site/i), ' HTTPS://Bank.COM/x ');
  await user.click(screen.getByRole('button', { name: 'Add site' }));

  const item = (await screen.findByText('bank.com')).closest('li')!;
  expect(within(item).getByText(/On this device only, not saved to your account yet/)).toBeTruthy();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const status = screen.getByRole('status');
  await waitFor(() =>
    expect(status.textContent).toContain('2 items from bank.com waiting on this device were deleted.'),
  );
  expect(status.textContent).toContain('Items already in your account stay there. Delete them in the dashboard.');
  expect((await alice().getSettings()).excludedSites).toEqual(['bank.com']);
  expect(await ExtensionStorage.loadPending()).toHaveLength(1);
  expect(send).toHaveBeenCalledWith({ type: 'sync-now' });
});

test('a covered host or an invalid entry stores nothing and shows the message', async () => {
  const user = userEvent.setup();
  await giveConsent();
  await ExtensionStorage.updateSettings({ excludedSites: ['example.com'] });
  render(<PrivacyPage />);
  const input = await screen.findByLabelText(/add a site/i);
  await user.type(input, 'news.example.com');
  await user.click(screen.getByRole('button', { name: 'Add site' }));
  expect(await screen.findByText('news.example.com is already excluded (example.com).')).toBeTruthy();
  await user.clear(input);
  await user.type(input, 'not a site');
  await user.click(screen.getByRole('button', { name: 'Add site' }));
  expect(await screen.findByText('Enter a site like example.com.')).toBeTruthy();
  expect((await alice().getSettings()).excludedSites).toEqual(['example.com']);
  expect((await alice().getSyncState()).siteChanges).toEqual([]);
});

test('with 500 sites adding is disabled and the reason is shown', async () => {
  await giveConsent();
  await ExtensionStorage.updateSettings({
    excludedSites: Array.from({ length: 500 }, (_, i) => `s${i}.example.com`),
  });
  render(<PrivacyPage />);
  expect(await screen.findByText(/the most TopicTrail allows/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Add site' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByLabelText(/add a site/i) as HTMLInputElement).disabled).toBe(true);
});

test('removing asks first with the default-list line; Escape cancels, confirming removes', async () => {
  const user = userEvent.setup();
  await giveConsent();
  await ExtensionStorage.updateSettings({
    excludedSites: ['mail.google.com', 'example.com'],
  });
  render(<PrivacyPage />);
  await user.click(await screen.findByRole('button', { name: 'Remove mail.google.com' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByText('Pages on mail.google.com may be captured again.')).toBeTruthy();
  expect(within(dialog).getByText('It was excluded by default because it is sensitive.')).toBeTruthy();
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await alice().getSettings()).excludedSites).toEqual(['mail.google.com', 'example.com']);

  await user.click(screen.getByRole('button', { name: 'Remove mail.google.com' }));
  await user.click(await screen.findByRole('button', { name: 'Remove site' }));
  await waitFor(async () => expect((await alice().getSettings()).excludedSites).toEqual(['example.com']));
  expect((await alice().getSyncState()).siteChanges).toEqual([{ op: 'remove', host: 'mail.google.com' }]);
  expect(send).toHaveBeenCalledWith({ type: 'sync-now' });
});

test('default sites are labelled, others are not; the never-captured rule is plain text', async () => {
  await giveConsent();
  await ExtensionStorage.updateSettings({
    excludedSites: ['mail.google.com', 'example.com'],
  });
  render(<PrivacyPage />);
  const defaultItem = (await screen.findByText('mail.google.com')).closest('li')!;
  expect(within(defaultItem).getByText(/Excluded by default/)).toBeTruthy();
  expect(within(screen.getByText('example.com').closest('li')!).queryByText(/Excluded by default/)).toBeNull();
  expect(
    screen.getByText(
      /pages under \/admin, \/wp-admin, \/login, \/signin, \/account, \/checkout and \/settings are never captured/,
    ),
  ).toBeTruthy();
});

test('a refused site change shows the message and the site stays excluded', async () => {
  await giveConsent();
  await alice().excludeSite('bank.com');
  await alice().rejectSiteChanges([{ op: 'add', host: 'bank.com' }]);
  render(<PrivacyPage />);
  expect(
    await screen.findByText("Couldn't save bank.com to your account. It stays excluded on this device."),
  ).toBeTruthy();
  expect(screen.getByText('bank.com')).toBeTruthy();
});

test('video rule: out-of-range values are refused, valid ones saved, defaults restored', async () => {
  const user = userEvent.setup();
  await giveConsent();
  render(<PrivacyPage />);
  const pct = await screen.findByLabelText(/share of the video watched/i);
  const secs = screen.getByLabelText(/minimum watching time/i);
  expect(screen.getByText(/These apply to YouTube videos\./)).toBeTruthy();

  await user.clear(pct);
  await user.type(pct, '5');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Choose 10 to 100 %, in steps of 5.')).toBeTruthy();
  await user.clear(pct);
  await user.type(pct, '50');
  await user.clear(secs);
  await user.type(secs, '130');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Choose 5 to 120 seconds.')).toBeTruthy();
  expect(await alice().getSettings()).toMatchObject({
    engagementThreshold: 0.1,
    continuationTimeSec: 5,
  });
  expect((await alice().getSyncState()).ruleDirty).toBe(false);

  await user.clear(secs);
  await user.type(secs, '30');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(async () =>
    expect(await alice().getSettings()).toMatchObject({
      engagementThreshold: 0.5,
      continuationTimeSec: 30,
    }),
  );
  expect((await alice().getSyncState()).ruleDirty).toBe(true);
  expect(await screen.findByText('Not saved to your account yet.')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Back to defaults' }));
  await waitFor(async () =>
    expect(await alice().getSettings()).toMatchObject({
      engagementThreshold: 0.1,
      continuationTimeSec: 5,
    }),
  );
});

test('a stored value outside the range is shown as it is with "Set elsewhere"', async () => {
  await giveConsent();
  await ExtensionStorage.updateSettings({
    engagementThreshold: 0,
    continuationTimeSec: 0,
  });
  render(<PrivacyPage />);
  expect(((await screen.findByLabelText(/share of the video watched/i)) as HTMLInputElement).value).toBe('0');
  expect(screen.getByText(/Set elsewhere/)).toBeTruthy();
});

test('a refused video rule shows the message', async () => {
  await giveConsent();
  await alice().saveRule({ engagementThreshold: 0.5, continuationTimeSec: 30 });
  await alice().rejectRule({
    engagementThreshold: 0.5,
    continuationTimeSec: 30,
  });
  render(<PrivacyPage />);
  expect(await screen.findByText("Couldn't save the video rule to your account.")).toBeTruthy();
});

test('the reminder interval defaults to weekly, can be changed and the notification hint is shown', async () => {
  const user = userEvent.setup();
  await giveConsent(true);
  render(<PrivacyPage />);
  const select = (await screen.findByLabelText(/remind me/i)) as HTMLSelectElement;
  expect(select.value).toBe('7');
  expect(
    screen.getByText("If you don't see reminders, allow notifications for Google Chrome in your system settings."),
  ).toBeTruthy();
  await user.selectOptions(select, 'Every day');
  await waitFor(async () => expect((await alice().getReminder()).intervalDays).toBe(1));
  expect(send).toHaveBeenCalledWith({ type: 'sync-now' });
});

test('the dashboard link opens safely; export is mentioned only when switched on; without a URL there is no link', async () => {
  vi.stubEnv('WXT_DASHBOARD_URL', 'https://dash.example.test');
  await giveConsent();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const { unmount } = render(<PrivacyPage />);
  const link = await screen.findByRole('link', { name: /dashboard/i });
  expect(link.getAttribute('href')).toBe('https://dash.example.test/');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  expect(screen.getByText(/open it and choose Privacy\./)).toBeTruthy();
  expect(screen.queryByText(/export your data/i)).toBeNull();
  expect(fetchSpy).not.toHaveBeenCalled();
  unmount();

  exportFlag.value = true;
  vi.stubEnv('WXT_DASHBOARD_URL', '');
  render(<PrivacyPage />);
  expect(await screen.findByText(/You can export your data there too\./)).toBeTruthy();
  // The section nav's in-page links are always there (BAC-94 R-16); the dashboard link is not.
  expect(screen.queryByRole('link', { name: /dashboard/i })).toBeNull();
});

test('an account switch makes a stale click refuse, then shows the new account', async () => {
  const user = userEvent.setup();
  await giveConsent();
  await ExtensionStorage.updateSettings({ excludedSites: ['example.com'] });
  // The page does not hear about the switch, as if the click came first.
  vi.spyOn(ExtensionStorage, 'watchActive').mockReturnValue(() => undefined);
  render(<PrivacyPage />);
  await user.click(await screen.findByRole('button', { name: 'Remove example.com' }));
  await signInAs(BOB);
  await user.click(await screen.findByRole('button', { name: 'Remove site' }));
  expect(await screen.findByText('You switched accounts. Nothing was changed.')).toBeTruthy();
  expect(await screen.findByText(BOB.email)).toBeTruthy();
  expect((await alice().getSettings()).excludedSites).toEqual(['example.com']);
  expect(screen.queryByText('example.com')).toBeNull();
});

test('a stored host with markup is rendered as text', async () => {
  await giveConsent();
  await ExtensionStorage.updateSettings({
    excludedSites: ['<img src=x onerror=alert(1)>.com'],
  });
  const { container } = render(<PrivacyPage />);
  expect(await screen.findByText('<img src=x onerror=alert(1)>.com')).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
});

// ---- BAC-94 PR 3: page chrome ----

test('BAC-94 R-16: the section nav links to each section, in order', async () => {
  await giveConsent(true);
  render(<PrivacyPage />);
  const nav = await screen.findByRole('navigation', { name: 'Sections' });
  const links = within(nav).getAllByRole('link');
  expect(links.map((a) => a.textContent)).toEqual([
    'Tracking',
    'What may be captured',
    'Excluded sites',
    'When a video counts',
    'Reminders',
    'Your data',
  ]);
  for (const link of links) {
    const id = link.getAttribute('href')!.slice(1);
    expect(document.getElementById(id)?.tagName).toBe('SECTION');
  }
});

test('BAC-94 R-16, R-17: the email shows once, in the app bar, after "Signed in as"', async () => {
  await giveConsent(true);
  render(<PrivacyPage />);
  const email = await screen.findByText(ALICE.email);
  expect(email.closest('header')).toBeTruthy();
  expect(email.parentElement?.textContent).toBe(`Signed in as ${ALICE.email}`);
  expect(screen.getAllByText(ALICE.email)).toHaveLength(1);
});
