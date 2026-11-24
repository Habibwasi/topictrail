// Manual test harness for the BAC-9 real-article checks (R5). Bundle it (see
// README.md), then paste the bundle into the DevTools console on an article.
// It shows the probe's live snapshot in an overlay. Nothing is stored or sent.
import { observeCurrentPage, type PageObservation } from '../../lib/webpage/browserAdapter';
import type { EngagementSnapshot } from '../../lib/webpage/engagementProbe';

declare global {
  interface Window { __bac9?: { stop: () => void; trace: () => unknown; log: unknown[] } }
}

window.__bac9?.stop();

const box = document.createElement('pre');
box.style.cssText = [
  'position:fixed', 'right:12px', 'bottom:12px', 'z-index:2147483647', 'margin:0',
  'padding:10px 12px', 'font:12px/1.5 ui-monospace,Consolas,monospace', 'color:#fff',
  'background:rgba(20,20,20,.88)', 'border-radius:8px', 'pointer-events:none', 'white-space:pre',
].join(';');
box.textContent = 'BAC-9 probe starting…';
document.documentElement.appendChild(box);

const started = Date.now();
const log: Array<{ s: number; event: string }> = [];
let firstQualifiedAt: number | null = null;
let previous: EngagementSnapshot | null = null;
// The adapter publishes once while it is being set up, before this is assigned.
let observation: PageObservation | null = null;

const render = (snap: EngagementSnapshot): void => {
  const s = Math.round((Date.now() - started) / 1000);
  if (snap.qualified && firstQualifiedAt === null) {
    firstQualifiedAt = s;
    log.push({ s, event: 'QUALIFIED' });
    console.log(`[BAC-9] qualified after ${s} s`, snap);
  }
  if (previous && previous.idle !== snap.idle) log.push({ s, event: snap.idle ? 'idle' : 'active' });
  if (previous && previous.visible !== snap.visible) log.push({ s, event: snap.visible ? 'visible+focused' : 'hidden/unfocused' });
  previous = snap;
  const depth = snap.scrollDepthRatio === null ? 'unknown' : `${Math.round(snap.scrollDepthRatio * 100)} %`;
  box.textContent = [
    `BAC-9 probe  (${snap.ruleVersion})`,
    `time on page   ${s} s`,
    `active dwell   ${snap.activeDwellSeconds.toFixed(0)} s / 30 s`,
    `scroll depth   ${depth} / 25 %`,
    `visible+focus  ${snap.visible ? 'yes' : 'NO'}`,
    `idle           ${snap.idle ? 'YES' : 'no'}`,
    `QUALIFIED      ${snap.qualified ? `YES (at ${firstQualifiedAt} s)` : 'no'}`,
    `trace samples  ${observation?.scrollTrace().length ?? 0}`,
  ].join('\n');
};

observation = observeCurrentPage(render);
const active = observation;

window.__bac9 = {
  stop: () => { active.stop(); box.remove(); console.log('[BAC-9] stopped', log); },
  trace: () => active.scrollTrace(),
  log,
};
console.log('[BAC-9] observing this page. __bac9.stop() to end, __bac9.log for events, __bac9.trace() for R-10 samples.');
