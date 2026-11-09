import { EngagementProbe, PROVISIONAL_RULE, type EngagementRule, type EngagementSnapshot } from './engagementProbe';

/** Connects the in-memory probe to one page without reading its text or URL. */
export function observeCurrentPage(
  onSnapshot: (snapshot: EngagementSnapshot) => void,
  rule: EngagementRule = { ...PROVISIONAL_RULE },
  doc: Document = document,
  win: Window = window,
  now: () => number = Date.now,
): () => void {
  const probe = new EngagementProbe(rule, now());
  const scrollingElement = doc.scrollingElement;

  const publish = (snapshot: EngagementSnapshot): void => onSnapshot(snapshot);
  const activity = (event: Event): void => {
    if (event.isTrusted) publish(probe.recordActivity(now()));
  };
  const scroll = (event: Event): void => {
    if (!event.isTrusted || !scrollingElement) return;
    publish(probe.recordScroll(win.scrollY, win.innerHeight, scrollingElement.scrollHeight, now()));
  };
  const visibility = (): void => publish(probe.setVisible(doc.visibilityState === 'visible', now()));

  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
    doc.addEventListener(type, activity, { passive: true });
  }
  win.addEventListener('scroll', scroll, { passive: true });
  doc.addEventListener('visibilitychange', visibility);
  if (doc.visibilityState !== 'visible') probe.setVisible(false, now());
  const timer = setInterval(() => publish(probe.sample(now())), 1000);

  return () => {
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) doc.removeEventListener(type, activity);
    win.removeEventListener('scroll', scroll);
    doc.removeEventListener('visibilitychange', visibility);
    if (timer !== undefined) clearInterval(timer);
  };
}
