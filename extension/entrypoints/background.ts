import { AuthNotConfigured, createAuth, type AuthBackend } from '../lib/auth';
import { refreshBadge } from '../lib/badge';
import { handleCapture, isCaptureRequest, isSenderAllowed } from '../lib/captureHandler';
import { loadConfig, ownOrigins, type AppConfig } from '../lib/config';
import { createDevTokenBackend } from '../lib/devTokenBackend';
import { ExtensionStorage } from '../lib/extensionStorage';
import { createFirebaseBackend } from '../lib/firebaseBackend';
import type { BackgroundRequest } from '../lib/messages';
import { checkReminder, onReminderClick } from '../lib/reminders';
import { createSyncClient } from '../lib/syncClient';
import { createSyncScheduler, ensurePeriodicAlarm, PERIOD_MINUTES, queueGrew } from '../lib/syncScheduler';

const SYNC_ALARM = 'topictrail-sync';
const RETRY_ALARM = 'topictrail-retry';

function safeConfig(): AppConfig {
  try {
    return loadConfig();
  } catch {
    // An unsafe API URL (R-9) turns sync off instead of sending anything.
    return { apiBaseUrl: null, firebase: null, googleClientId: null };
  }
}

const notConfigured: AuthBackend = {
  signIn: () => Promise.reject(new AuthNotConfigured()),
  signOut: async () => {},
  currentAccount: async () => null,
  getIdToken: () => Promise.reject(new AuthNotConfigured()),
};

function createBackend(config: AppConfig): AuthBackend {
  // R-20: development builds only. Production builds drop this branch and the module.
  if (import.meta.env.DEV && import.meta.env.WXT_DEV_TEST_ID_TOKEN) {
    return createDevTokenBackend(import.meta.env.WXT_DEV_TEST_ID_TOKEN);
  }
  if (config.firebase && config.googleClientId) {
    return createFirebaseBackend(config.firebase, config.googleClientId, {
      launchWebAuthFlow: (details) => browser.identity.launchWebAuthFlow(details),
      getRedirectURL: () => browser.identity.getRedirectURL(),
    });
  }
  return notConfigured;
}

export default defineBackground(() => {
  const config = safeConfig();
  const auth = createAuth(createBackend(config));
  const apiBaseUrl = config.apiBaseUrl;
  const captureContext = { ownOrigins: ownOrigins() };

  const scheduler = createSyncScheduler({
    now: () => Date.now(),
    createClient: (account, session) =>
      apiBaseUrl
        ? createSyncClient({
            baseUrl: apiBaseUrl,
            fetch: (input, init) => fetch(input, init),
            getIdToken: session.getIdToken,
            signal: session.signal,
            store: ExtensionStorage.forAccount(account.uid),
          })
        : null,
    sessionFor: auth.sessionFor,
    setRetryAt: async (at) => {
      if (at === null) await browser.alarms.clear(RETRY_ALARM);
      else await browser.alarms.create(RETRY_ALARM, { when: at });
    },
  });

  // Every service-worker start: line up the stored account with the session (R-3).
  const ready = auth.restore().catch(() => null);

  // The badge must be right after install, browser restart and any change (BAC-26 R-11, R-8).
  const refresh = () => void refreshBadge();
  refresh();

  // A new item in the active account's queue triggers a sync 10 s later (R-19).
  let seen: { uid: string; count: number } | null = null;
  let seenConsent: string | null = null;
  ExtensionStorage.watchActive(() => {
    refresh();
    void (async () => {
      const account = await ExtensionStorage.getActiveAccount();
      const count = (await ExtensionStorage.loadPending()).length;
      if (account && queueGrew(seen, account.uid, count)) scheduler.noteNewItem();
      seen = account ? { uid: account.uid, count } : null;
      // A consent change (notably a withdrawal) reaches the server soon, not at the next period.
      // Only a new consent record (not every later write) triggers it, so a failing push cannot loop.
      const consent = account ? await ExtensionStorage.getConsent() : null;
      const record = consent && !consent.synced ? JSON.stringify([account!.uid, consent.record]) : null;
      if (record && record !== seenConsent) void scheduler.run('popup');
      seenConsent = record;
    })();
  });

  // Tracking reminders ride on the sync alarm and the start-up check (BAC-48 R-25).
  const remind = () =>
    void ready
      .then(async () => {
        const account = await ExtensionStorage.getActiveAccount();
        if (!account) return; // R-26: nobody signed in
        await checkReminder(ExtensionStorage.forAccount(account.uid), (id, options) =>
          browser.notifications.create(id, options),
        );
      })
      .catch(() => undefined); // a blocked or failed notice changes nothing else (R-27)
  const reminderClicked = (id: string) =>
    void onReminderClick(id, {
      openPrivacyPage: () => browser.tabs.create({ url: browser.runtime.getURL('/privacy.html') }),
      clear: (notificationId) => browser.notifications.clear(notificationId),
    });
  browser.notifications.onClicked.addListener(reminderClicked);
  browser.notifications.onButtonClicked.addListener(reminderClicked);

  void ensurePeriodicAlarm(browser.alarms, SYNC_ALARM, PERIOD_MINUTES);
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === SYNC_ALARM) {
      void ready.then(() => scheduler.run('alarm'));
      remind();
    }
    if (alarm.name === RETRY_ALARM) void ready.then(() => scheduler.run('retry'));
  });

  const onStart = () => {
    refresh();
    void ready.then(() => scheduler.run('startup'));
    remind();
  };
  browser.runtime.onInstalled.addListener(onStart);
  browser.runtime.onStartup.addListener(onStart);

  async function handle(request: BackgroundRequest) {
    await ready;
    switch (request.type) {
      case 'sign-in':
      case 'confirm-switch': {
        const result = request.type === 'sign-in' ? await auth.signIn() : await auth.confirmSwitch(request.choice);
        if (result.status === 'signed-in') void scheduler.run('sign-in');
        return result;
      }
      case 'sign-out':
        await auth.signOut();
        return { ok: true };
      case 'sync-now':
        void scheduler.run('popup');
        return { ok: true };
    }
  }

  browser.runtime.onMessage.addListener((request: unknown, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return false;
    // Messages from a tab come from a content script and may only capture (BAC-8 R-14). Article
    // messages must come from the article script, video messages from www.youtube.com (BAC-49 R-17).
    if (sender.tab) {
      if (!isCaptureRequest(request) || !isSenderAllowed(request, sender, browser.runtime.id)) return false;
      const context = { ...captureContext, senderOrigin: new URL(sender.url!).origin };
      // Wait for the session restore: capture must not run against a not-yet-restored account.
      void ready.then(() => handleCapture(request, context)).then(sendResponse, () => sendResponse(null));
      return true;
    }
    void handle(request as BackgroundRequest).then(sendResponse, () =>
      sendResponse({ status: 'error', reason: 'FAILED' }),
    );
    return true; // the answer comes asynchronously
  });
});
