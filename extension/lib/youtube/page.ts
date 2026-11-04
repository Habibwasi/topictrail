// The only code that knows how YouTube's page is built (BAC-8 R-15). If YouTube changes
// its layout, fix it here. Everything else works with the values these functions return.
import { youtubeVideoId } from '../urlRules';

const MAX_TITLE = 1000;
const MAX_DESCRIPTION = 5000;

/** The video ID of the watch or Shorts page shown in `doc`, otherwise null (R-4). */
export function currentVideoId(doc: Document = document): string | null {
  return youtubeVideoId(doc.location.href);
}

/**
 * The main `<video>` of the watch page or the active Short. YouTube can keep more than one
 * player in the page (hover previews from the home page, the Shorts player after visiting
 * Shorts), so the selectors are tried in order, most specific first.
 */
export function mainVideo(doc: Document = document): HTMLVideoElement | null {
  const isShorts = doc.location.pathname.startsWith('/shorts/');
  const selectors = isShorts
    ? ['ytd-reel-video-renderer[is-active] video', '#shorts-player video']
    : ['ytd-watch-flexy #movie_player video', '#movie_player video.html5-main-video', '#movie_player video'];
  for (const selector of selectors) {
    const video = doc.querySelector<HTMLVideoElement>(selector);
    if (video) return video;
  }
  return null;
}

function playerOf(video: HTMLVideoElement): Element | null {
  return video.closest('.html5-video-player');
}

/** YouTube marks its player with `ad-showing` while an ad plays (R-5). */
export function isAdShowing(video: HTMLVideoElement): boolean {
  return playerOf(video)?.classList.contains('ad-showing') ?? false;
}

/**
 * Live streams (R-8). YouTube gives a live stream a finite length (the part that can be
 * rewound, e.g. 19311.5 s), so the length can't tell. The player's time display is marked
 * `ytp-live` on live streams only (seen in manual check M7, 2026-11-04). The "Live" badge
 * button is in every player, so it is not used. `NaN` only means the video hasn't loaded yet.
 */
export function isLive(video: HTMLVideoElement): boolean {
  const player = playerOf(video);
  return (
    video.duration === Infinity ||
    (player?.classList.contains('ytp-live') ?? false) ||
    !!player?.querySelector('.ytp-time-display.ytp-live')
  );
}

/** The video title without "(3) " and " - YouTube" (R-11); null if there is none. */
export function readTitle(doc: Document = document): string | null {
  const fromTitle = doc.title
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s*-\s*YouTube\s*$/, '')
    .trim();
  const heading = doc.querySelector('ytd-watch-metadata h1')?.textContent?.trim() ?? '';
  const title = fromTitle && fromTitle !== 'YouTube' ? fromTitle : heading;
  return title ? title.slice(0, MAX_TITLE) : null;
}

/**
 * The meta description, but only if it belongs to `videoId` (R-12). YouTube changes
 * videos without reloading and leaves the first page's meta tags in place, so the
 * description is used only when `og:url` names the same video.
 */
export function readDescription(videoId: string, doc: Document = document): string | undefined {
  const ogUrl = doc.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content ?? '';
  if (youtubeVideoId(ogUrl) !== videoId) return undefined;
  const text = doc.querySelector<HTMLMetaElement>('meta[name="description"]')?.content?.trim();
  return text ? text.slice(0, MAX_DESCRIPTION) : undefined;
}

/** Calls `cb` when YouTube moves to another page without reloading (R-9). */
export function onNavigate(cb: () => void, win: Window = window): () => void {
  let href = win.location.href;
  const check = () => {
    if (win.location.href !== href) {
      href = win.location.href;
      cb();
    }
  };
  win.document.addEventListener('yt-navigate-finish', check);
  win.addEventListener('popstate', check);
  // Shorts swipes don't always fire the event above.
  const timer = win.setInterval(check, 1000);
  return () => {
    win.document.removeEventListener('yt-navigate-finish', check);
    win.removeEventListener('popstate', check);
    win.clearInterval(timer);
  };
}
