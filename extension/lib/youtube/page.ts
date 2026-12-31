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

/** `document.title` without "(3) " and " - YouTube"; '' when it is only "YouTube". */
function titleFromDocument(doc: Document): string {
  const title = doc.title
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s*-\s*YouTube\s*$/, '')
    .trim();
  return title === 'YouTube' ? '' : title;
}

function watchHeading(doc: Document): string {
  return doc.querySelector('ytd-watch-metadata h1')?.textContent?.trim() ?? '';
}

/** The video title without "(3) " and " - YouTube" (R-11); null if there is none. */
export function readTitle(doc: Document = document): string | null {
  const title = titleFromDocument(doc) || watchHeading(doc);
  return title ? title.slice(0, MAX_TITLE) : null;
}

/** Collapses spaces and tabs, keeps line breaks (at most one blank line), cuts to 5000. */
function cleanDescription(text: string | null | undefined): string | undefined {
  const clean = (text ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clean ? clean.slice(0, MAX_DESCRIPTION) : undefined;
}

/** The meta description when `og:url` names `videoId` (BAC-72 R-1). */
function metaDescription(videoId: string, doc: Document): string | undefined {
  const ogUrl = doc.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content ?? '';
  if (youtubeVideoId(ogUrl) !== videoId) return undefined;
  return cleanDescription(doc.querySelector<HTMLMetaElement>('meta[name="description"]')?.content);
}

/**
 * Whether YouTube shows its "No description has been added to this video" line (BAC-97 R-1).
 * The wording depends on the user's language, so only its visibility counts. On a video with a
 * description the element is empty and has `hidden` (seen on YouTube 2026-12-18).
 */
function saysNoDescription(doc: Document): boolean {
  const placeholder = doc.querySelector('ytd-watch-metadata #description-placeholder');
  return !!placeholder && !placeholder.hasAttribute('hidden') && !!placeholder.textContent?.trim();
}

/**
 * The watch page's description box, only when the page shows it belongs to `videoId`
 * (BAC-72 R-2): `ytd-watch-flexy[video-id]` names the video and the heading equals the
 * page title. YouTube can update `video-id` before it redraws the box, so both are needed.
 * The full text is in `#expanded` once "…more" was clicked, otherwise in the snippet
 * (seen on YouTube 2026-11-18). Only the text is read, not the views/date line (R-4).
 * A video without a description leaves the previous video's text in the hidden box (BAC-97).
 */
function pageDescription(videoId: string, doc: Document): string | undefined {
  if (!showsVideo(videoId, doc)) return undefined;
  const title = titleFromDocument(doc).replace(/\s+/g, ' ');
  if (!title || watchHeading(doc).replace(/\s+/g, ' ') !== title) return undefined;
  if (saysNoDescription(doc)) return undefined;
  const box = doc.querySelector('ytd-watch-metadata #description-inline-expander');
  return (
    cleanDescription(box?.querySelector('#expanded yt-attributed-string')?.textContent) ??
    cleanDescription(box?.querySelector('#attributed-snippet-text')?.textContent)
  );
}

/**
 * The description of `videoId`, or undefined; never another video's (BAC-8 R-12, BAC-72).
 * YouTube changes videos without reloading and leaves the first page's meta tags in place,
 * so the meta description is used only when `og:url` names the same video; after in-app
 * navigation the watch page's own description box is used instead.
 */
export function readDescription(videoId: string, doc: Document = document): string | undefined {
  // BAC-97 R-10: YouTube's "no description" line for this video wins over both sources. The
  // meta tag can keep the previous video's text, or YouTube's own site text on a direct load.
  if (showsVideo(videoId, doc) && saysNoDescription(doc)) return undefined;
  return metaDescription(videoId, doc) ?? pageDescription(videoId, doc);
}

/** Whether the watch page currently shows `videoId` (`ytd-watch-flexy[video-id]`). */
function showsVideo(videoId: string, doc: Document): boolean {
  return doc.location.pathname === '/watch' && doc.querySelector('ytd-watch-flexy')?.getAttribute('video-id') === videoId;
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
