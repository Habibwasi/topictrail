// Build-time configuration (BAC-32 R-9, R-22). Values come from `.env` files;
// see `.env.example`. Nothing about the server is hard-coded.

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Checks the API base URL. `https` only; plain `http` only for localhost in a
 * development build. Returns null when it is not set.
 */
export function parseApiBaseUrl(raw: string | undefined, isDevBuild: boolean): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError('WXT_API_BASE_URL is not a valid URL');
  }
  const localDev = url.protocol === 'http:' && isDevBuild && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !localDev) {
    throw new ConfigError('WXT_API_BASE_URL must use https (http only for localhost in development)');
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
}

export interface AppConfig {
  apiBaseUrl: string | null;
  firebase: FirebaseConfig | null;
  googleClientId: string | null;
}

/** Reads the configuration of this build. Throws `ConfigError` on an unsafe API URL. */
export function loadConfig(): AppConfig {
  // Each variable is read by name. Taking the whole env object makes
  // Vite inline every WXT_* value, including the dev-only test token (R-20).
  const env = {
    WXT_API_BASE_URL: import.meta.env.WXT_API_BASE_URL,
    WXT_FIREBASE_API_KEY: import.meta.env.WXT_FIREBASE_API_KEY,
    WXT_FIREBASE_AUTH_DOMAIN: import.meta.env.WXT_FIREBASE_AUTH_DOMAIN,
    WXT_FIREBASE_PROJECT_ID: import.meta.env.WXT_FIREBASE_PROJECT_ID,
    WXT_GOOGLE_OAUTH_CLIENT_ID: import.meta.env.WXT_GOOGLE_OAUTH_CLIENT_ID,
  };
  const firebase =
    env.WXT_FIREBASE_API_KEY && env.WXT_FIREBASE_AUTH_DOMAIN && env.WXT_FIREBASE_PROJECT_ID
      ? {
          apiKey: env.WXT_FIREBASE_API_KEY,
          authDomain: env.WXT_FIREBASE_AUTH_DOMAIN,
          projectId: env.WXT_FIREBASE_PROJECT_ID,
        }
      : null;
  return {
    apiBaseUrl: parseApiBaseUrl(env.WXT_API_BASE_URL, import.meta.env.DEV),
    firebase,
    googleClientId: env.WXT_GOOGLE_OAUTH_CLIENT_ID || null,
  };
}

/**
 * Origins of the given URLs, skipping unset and invalid ones (BAC-49 Decision 10). Lenient on
 * purpose: this only adds exclusions, so a bad value must not turn capture off.
 */
export function parseOwnOrigins(...raw: Array<string | undefined>): string[] {
  return raw.flatMap((value) => {
    if (!value?.trim()) return [];
    try {
      return [new URL(value.trim()).origin];
    } catch {
      return [];
    }
  });
}

/** `WXT_FIREBASE_AUTH_DOMAIN` is a bare host (`topictrail.firebaseapp.com`); as a URL for `parseOwnOrigins`. */
export function authDomainUrl(domain: string | undefined): string | undefined {
  const d = domain?.trim();
  if (!d) return undefined;
  return d.includes('://') ? d : `https://${d}`;
}

/**
 * The extension's own origins, never captured as articles (BAC-49 R-2, Decision 10): the API,
 * the dashboard and the Firebase Authentication domain (in production `topictrail.web.app` and
 * `topictrail.firebaseapp.com`).
 */
export function ownOrigins(): string[] {
  return parseOwnOrigins(
    import.meta.env.WXT_API_BASE_URL,
    import.meta.env.WXT_DASHBOARD_URL,
    authDomainUrl(import.meta.env.WXT_FIREBASE_AUTH_DOMAIN),
  );
}

/**
 * The dashboard's web address from the build, only if it is a valid http(s) URL (BAC-48 R-28).
 * The popup's "Open my library" and the privacy page's dashboard link use it (BAC-94 R-12).
 */
export function dashboardUrl(raw: string | undefined = import.meta.env.WXT_DASHBOARD_URL): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Whether the dashboard export button works (BAC-44, BAC-59 R-14). On since PR #82 switched the
 * dashboard's `EXPORT_AVAILABLE` on; the privacy page then says the user can export there too (BAC-48 R-28).
 */
export const DASHBOARD_EXPORT_AVAILABLE = true;
