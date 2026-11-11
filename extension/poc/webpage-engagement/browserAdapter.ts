import { EngagementProbe, PROVISIONAL_RULE, type EngagementRule, type EngagementSnapshot } from './engagementProbe';

const POINTER_MOVE_THROTTLE_MS = 1_000;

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
  let lastPointerActivity = -POINTER_MOVE_THROTTLE_MS;
  const pointerActivity = (event: Event): void => {
    const t = now();
    if (!event.isTrusted || t - lastPointerActivity < POINTER_MOVE_THROTTLE_MS) return;
    lastPointerActivity = t;
    publish(probe.recordActivity(t));
  };
  const scroll = (event: Event): void => {
    if (!event.isTrusted || !scrollingElement) return;
    probe.recordActivity(now());
    publish(probe.recordScroll(win.scrollY, win.innerHeight, scrollingElement.scrollHeight, now()));
  };
  const engaged = (): boolean => doc.visibilityState === 'visible' && doc.hasFocus();
  const engagement = (): void => publish(probe.setVisible(engaged(), now()));

  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
    doc.addEventListener(type, activity, { passive: true });
  }
  doc.addEventListener('pointermove', pointerActivity, { passive: true });
  win.addEventListener('scroll', scroll, { passive: true });
  doc.addEventListener('visibilitychange', engagement);
  win.addEventListener('focus', engagement);
  win.addEventListener('blur', engagement);
  if (!engaged()) probe.setVisible(false, now());
  // Measure once so a page that fits in the window counts as fully scrolled (BAC-7 R-7).
  if (scrollingElement) {
    publish(probe.recordScroll(win.scrollY, win.innerHeight, scrollingElement.scrollHeight, now()));
  }
  const timer = setInterval(() => publish(probe.sample(now())), 1000);

  return () => {
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) doc.removeEventListener(type, activity);
    doc.removeEventListener('pointermove', pointerActivity);
    win.removeEventListener('scroll', scroll);
    doc.removeEventListener('visibilitychange', engagement);
    win.removeEventListener('focus', engagement);
    win.removeEventListener('blur', engagement);
    if (timer !== undefined) clearInterval(timer);
  };
}
