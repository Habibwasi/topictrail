import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

/** `https://host[:port]/*` for the API, from the build's environment (BAC-32 R-21, R-22). */
export function apiHostPermission(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    return `${new URL(raw.trim()).origin}/*`;
  } catch {
    return null;
  }
}

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // `npm run dev` would otherwise open Chrome with a new, empty profile each time, so
  // sign-in, consent and the queue would be gone after closing it (BAC-32 check M3).
  // The profile lives in `.wxt/chrome-data` (git-ignored); delete it for a fresh start.
  // (`chromiumArgs: ['--user-data-dir=…']` does not work: web-ext puts its own
  // temporary --user-data-dir first, and Chrome uses that one.)
  webExt: {
    chromiumProfile: resolve('.wxt/chrome-data'),
    keepProfileChanges: true,
  },
  // A function, so the values WXT loads from `.env` files are read at build time.
  manifest: () => {
    const apiPermission = apiHostPermission(process.env.WXT_API_BASE_URL);
    const key = process.env.WXT_EXTENSION_KEY?.trim();
    return {
      name: 'TopicTrail',
      description: 'Captures the videos and pages you engaged with, grouped by topic.',
      // BAC-32 R-21 (replaces BAC-26 R-21): storage, sign-in, timers. No tabs, no content scripts.
      // BAC-48 R-29: activeTab for "Don't capture <host>", notifications for the reminders.
      permissions: ['storage', 'identity', 'alarms', 'activeTab', 'notifications'],
      // Only the TopicTrail API. Google's sign-in endpoints allow cross-origin calls.
      ...(apiPermission ? { host_permissions: [apiPermission] } : {}),
      // A fixed key keeps the extension ID, and so the OAuth redirect URI, stable.
      ...(key ? { key } : {}),
      // BAC-49 R-5: capture never runs in an incognito window; the background also refuses
      // incognito senders, so a port of this check is not the only barrier.
      incognito: 'not_allowed',
    };
  },
});
