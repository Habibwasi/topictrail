// ContentCaptureScript on web pages (BAC-49, BAC-78). Wires the page module and the BAC-9 probe to
// the capture logic. No network, no storage: it only messages the extension's background (R-22).
import { ArticleCaptureScript } from '../lib/articleCapture';
import { observeCurrentPage, type PageObservation } from '../lib/webpage/browserAdapter';
import { PROVISIONAL_RULE } from '../lib/webpage/engagementProbe';
import { elementGeometry, historyEntryKey, isInDocument, readCanonical, readDescription, readingElement, readTitle } from '../lib/webpage/page';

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
        historyLength: () => history.length,
        historyEntryKey: () => historyEntryKey(),
        readingElement: () => readingElement(),
        inDocument: (el) => isInDocument(el),
      },
      (onSnapshot, onTick, element) => {
        // Page mode measures the whole page; article mode the <article> being read (BAC-78 R-6).
        const geometry = element ? elementGeometry(element as Element) : undefined;
        const o: PageObservation = observeCurrentPage(onSnapshot, { ...PROVISIONAL_RULE }, document, window, Date.now, onTick, geometry);
        return { stop: o.stop, pause: o.pause, resume: o.resume, measure: (el) => o.measure(elementGeometry(el as Element)) };
      },
      (request) => browser.runtime.sendMessage(request),
      () => new Date(),
      // Development builds only: decisions, never the title, description or URL (R-23).
      import.meta.env.DEV ? (message, data) => console.log('[TopicTrail]', message, data ?? '') : undefined,
    );

    const onNavigate = () => capture.onUrlMaybeChanged();
    const onPopState = () => capture.onPopState();
    const onScroll = () => capture.onScroll();
    const onInput = (event: Event) => {
      if (event.isTrusted) capture.onInput();
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onNavigate);
    window.addEventListener('scroll', onScroll, { passive: true });
    for (const type of INPUT) document.addEventListener(type, onInput, { passive: true });
    void capture.start();

    ctx.onInvalidated(() => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onNavigate);
      window.removeEventListener('scroll', onScroll);
      for (const type of INPUT) document.removeEventListener(type, onInput);
      capture.stop();
    });
  },
});
