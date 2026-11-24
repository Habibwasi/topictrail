// Pure URL rules: no storage or browser API, so the content script can use them (BAC-8 R-2, R-4, R-10).

/** First path segments that are never captured, whatever the settings (BAC-39). */
export const NEVER_CAPTURED_PATHS: readonly string[] = [
  'admin',
  'wp-admin',
  'login',
  'signin',
  'account',
  'checkout',
  'settings',
];

/** False for excluded hosts (and their subdomains) and the fixed path list (R-2). */
export function isUrlAllowed(url: string, excludedSites: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase();
  for (const site of excludedSites) {
    const s = site.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (s && (host === s || host.endsWith(`.${s}`))) return false;
  }
  const first = parsed.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
  return !(first && NEVER_CAPTURED_PATHS.includes(first));
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The video ID of a `www.youtube.com` watch or Shorts URL, otherwise null (R-4). */
export function youtubeVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.youtube.com') return null;
  let id: string | null = null;
  if (parsed.pathname === '/watch') id = parsed.searchParams.get('v');
  else {
    const m = /^\/shorts\/([^/]+)\/?$/.exec(parsed.pathname);
    if (m) id = m[1] ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/** The normalized URL sent for every YouTube video, Shorts included (R-10). */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

// ---- Articles (BAC-49) ----

/** `sourceUrl` may be at most this long (`UploadItem` in the API spec, R-13). */
export const MAX_SOURCE_URL = 2048;

function parseWebUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

/**
 * The normalized `sourceUrl` of a web page (R-13): http(s) only, without query and fragment.
 * The canonical URL is used instead only when it is absolute, http(s) and has the page's
 * origin (Decision 2). Null when the result is not a web URL or is longer than 2048.
 */
export function articleSourceUrl(pageUrl: string, canonical: string | null): string | null {
  const page = parseWebUrl(pageUrl);
  if (!page) return null;
  const canon = canonical ? parseWebUrl(canonical) : null;
  const u = canon && canon.origin === page.origin ? canon : page;
  const normalized = `${u.origin}${u.pathname}`;
  return normalized.length <= MAX_SOURCE_URL ? normalized : null;
}

/** `youtube.com` and any subdomain: YouTube is the video rule's (R-2, Decision 6). */
export function isYouTubeHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'youtube.com' || h.endsWith('.youtube.com');
}

/** Search-result pages, never captured because their titles carry the search terms (R-3). */
export const SEARCH_RESULT_PAGES: readonly { host: RegExp; path: string; query?: string }[] = [
  { host: /^(www\.)?google(\.[a-z]{2,3})?\.[a-z]{2,3}$/, path: '/search' },
  { host: /^www\.bing\.com$/, path: '/search' },
  { host: /^(www\.)?duckduckgo\.com$/, path: '/', query: 'q' },
  { host: /^search\.yahoo\.com$/, path: '/search' },
  { host: /^www\.ecosia\.org$/, path: '/search' },
  { host: /^www\.startpage\.com$/, path: '/sp/search' },
  { host: /^www\.startpage\.com$/, path: '/do/search' },
  { host: /^search\.brave\.com$/, path: '/search' },
];

/** True for a URL on the R-3 list. Checked before the query is stripped. */
export function isSearchResultPage(url: string): boolean {
  const u = parseWebUrl(url);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  return SEARCH_RESULT_PAGES.some(
    (p) =>
      p.host.test(host) &&
      (p.path === '/' ? path === '/' : path === p.path || path.startsWith(`${p.path}/`) || path.startsWith(`${p.path};`)) &&
      (!p.query || !!u.searchParams.get(p.query)),
  );
}

/**
 * A URL that may be captured as an article (R-2): `isUrlAllowed`, not YouTube, not a
 * search-result page, not the extension's own dashboard or API (Decision 10).
 */
export function isArticleUrlAllowed(url: string, excludedSites: readonly string[], ownOrigins: readonly string[]): boolean {
  const u = parseWebUrl(url);
  if (!u || !isUrlAllowed(url, excludedSites)) return false;
  if (isYouTubeHost(u.hostname) || isSearchResultPage(url)) return false;
  return !ownOrigins.includes(u.origin);
}
