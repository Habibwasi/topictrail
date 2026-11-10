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
