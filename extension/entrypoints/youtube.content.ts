// ContentCaptureScript on www.youtube.com (BAC-8). Wires the page module to the capture
// logic. No network, no storage: it only messages the extension's background (R-18).
import { ContentCaptureScript } from '../lib/contentCaptureScript';
import {
  currentVideoId,
  isAdShowing,
  isLive,
  mainVideo,
  onNavigate,
  readDescription,
  readTitle,
} from '../lib/youtube/page';

const PLAYER_EVENTS = ['timeupdate', 'play', 'pause', 'seeking', 'ended'] as const;

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    const capture = new ContentCaptureScript(
      {
        url: () => location.href,
        videoId: () => currentVideoId(),
        video: () => mainVideo(),
        visible: () => document.visibilityState === 'visible',
        isAdShowing,
        isLive,
        title: () => readTitle(),
        description: (id) => readDescription(id),
      },
      (request) => browser.runtime.sendMessage(request),
    );

    // Media events don't bubble, but capture-phase listeners on the document still see them.
    const onPlayer = (event: Event) => {
      if (event.target === mainVideo()) capture.onPlayerEvent();
    };
    for (const name of PLAYER_EVENTS) document.addEventListener(name, onPlayer, true);
    const onVisibility = () => capture.onPlayerEvent();
    document.addEventListener('visibilitychange', onVisibility);
    const stopNavigate = onNavigate(() => void capture.onPageChange());
    void capture.onPageChange();

    ctx.onInvalidated(() => {
      for (const name of PLAYER_EVENTS) document.removeEventListener(name, onPlayer, true);
      document.removeEventListener('visibilitychange', onVisibility);
      stopNavigate();
    });
  },
});
