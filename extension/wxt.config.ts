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
  // A function, so the values WXT loads from `.env` files are read at build time.
  manifest: () => {
    const apiPermission = apiHostPermission(process.env.WXT_API_BASE_URL);
    const key = process.env.WXT_EXTENSION_KEY?.trim();
    return {
      name: 'TopicTrail',
      description: 'Captures the videos and pages you engaged with, grouped by topic.',
      // BAC-32 R-21 (replaces BAC-26 R-21): storage, sign-in, timers. No tabs, no content scripts.
      permissions: ['storage', 'identity', 'alarms'],
      // Only the TopicTrail API. Google's sign-in endpoints allow cross-origin calls.
      ...(apiPermission ? { host_permissions: [apiPermission] } : {}),
      // A fixed key keeps the extension ID, and so the OAuth redirect URI, stable.
      ...(key ? { key } : {}),
    };
  },
});
