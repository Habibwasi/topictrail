// ContentCaptureScript on web pages (BAC-49). Wires the page module and the BAC-9 probe to
// the capture logic. No network, no storage: it only messages the extension's background (R-22).
import { ArticleCaptureScript } from '../lib/articleCapture';
import { observeCurrentPage } from '../lib/webpage/browserAdapter';
import { PROVISIONAL_RULE } from '../lib/webpage/engagementProbe';
import { readCanonical, readDescription, readTitle } from '../lib/webpage/page';

/** Input that lets a not-yet-allowed page ask the background again (R-4). */
const INPUT = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  // All of YouTube belongs to the video rule (R-21, Decision 6).
  excludeMatches: ['*://*.youtube.com/*'],
  allFrames: false,
  runAt: 'document_idle',
  main(ctx) {
    const capture = new ArticleCaptureScript(
      {
        url: () => location.href,
        visible: () => document.visibilityState === 'visible',
        title: (options) => readTitle(options),
        description: (options) => readDescription(options),
        canonical: () => readCanonical(),
      },
      (onSnapshot, onTick) => observeCurrentPage(onSnapshot, { ...PROVISIONAL_RULE }, document, window, Date.now, onTick),
      (request) => browser.runtime.sendMessage(request),
      () => new Date(),
      // Development builds only: decisions, never the title, description or URL (R-23).
      import.meta.env.DEV ? (message, data) => console.log('[TopicTrail]', message, data ?? '') : undefined,
    );

    const onNavigate = () => capture.onUrlMaybeChanged();
    const onInput = (event: Event) => {
      if (event.isTrusted) capture.onInput();
    };
    window.addEventListener('popstate', onNavigate);
    window.addEventListener('hashchange', onNavigate);
    for (const type of INPUT) document.addEventListener(type, onInput, { passive: true });
    void capture.start();

    ctx.onInvalidated(() => {
      window.removeEventListener('popstate', onNavigate);
      window.removeEventListener('hashchange', onNavigate);
      for (const type of INPUT) document.removeEventListener(type, onInput);
      capture.stop();
    });
  },
});
