import { ExtensionStorage } from '../../lib/extensionStorage';
import { sendToBackground } from '../../lib/messages';
import { scopeWords } from '../../lib/privacySettings';
import type { ContentType, FailedItem, SyncErrorCode, SyncState } from '../../lib/types';
import { AlertCircleIcon, CheckCircleIcon, PauseGlyph } from '../../lib/ui/icons';
import FailedItems from './FailedItems';

const SYNC_PROBLEMS: Record<SyncErrorCode, string> = {
  NOT_CONFIGURED: 'Uploading is not set up in this version of TopicTrail.',
  SESSION_EXPIRED: 'Your session has ended. Sign in again.',
  SIGNUP_CLOSED: "This Google account isn't allowed to use TopicTrail yet.",
  // The extension checks the server's consent instead of re-sending it (BAC-59 R-23).
  CONSENT_REQUIRED: 'TopicTrail has no consent on record for this account. Checking again shortly.',
  TRACKING_PAUSED: 'TopicTrail has tracking paused for this account. Will try again.',
  RATE_LIMITED: 'Too many uploads at once. Will try again later.',
  SERVER: 'TopicTrail is having problems. Will try again.',
  NETWORK: 'Cannot reach TopicTrail. Will try again.',
  UNEXPECTED: 'Uploading did not work. Will try again.',
};

/** The upload state in two parts: what waits, and the last problem if there was one (BAC-32 R-14). */
export function syncStatusParts(pendingCount: number, syncState: SyncState): { waiting: string; problem: string | null } {
  const waiting =
    pendingCount === 0
      ? 'Nothing is waiting to be uploaded.'
      : `${pendingCount} ${pendingCount === 1 ? 'item is' : 'items are'} waiting to be uploaded.`;
  return { waiting, problem: syncState.lastError ? SYNC_PROBLEMS[syncState.lastError] : null };
}

/** The upload state in words (BAC-32 R-1, R-14). */
export function syncStatusText(pendingCount: number, syncState: SyncState): string {
  const { waiting, problem } = syncStatusParts(pendingCount, syncState);
  return problem ? `${waiting} ${problem}` : waiting;
}

async function setTracking(on: boolean) {
  // Marks the change for the push to the server (R-17), then syncs right away.
  await ExtensionStorage.updateSettings({ trackingPaused: !on });
  await sendToBackground({ type: 'sync-now' }).catch(() => undefined);
}

interface Props {
  trackingPaused: boolean;
  allowedTypes: ContentType[];
  pendingCount: number;
  failedItems: FailedItem[];
  syncState: SyncState;
}

/** Tracking, the switch and the upload state in one card (BAC-94 R-8, R-9, R-11). */
function StatusCard({ trackingPaused, allowedTypes, pendingCount, failedItems, syncState }: Props) {
  const { waiting, problem } = syncStatusParts(pendingCount, syncState);
  return (
    <section className="card status-card" aria-label="Tracking and uploads">
      <div className="status-row">
        <span className={trackingPaused ? 'status-tile status-tile-paused' : 'status-tile'} aria-hidden="true">
          {trackingPaused ? <PauseGlyph /> : <span className="status-dot" />}
        </span>
        <div className="status-text">
          <p className="status-title" aria-live="polite">
            {trackingPaused ? 'Tracking is paused' : 'Tracking is on'}
          </p>
          <p className="status-sub">Captures: {scopeWords(allowedTypes)}</p>
        </div>
        <label className="switch">
          <span className="visually-hidden">Track what I watch and read</span>
          <input
            type="checkbox"
            role="switch"
            checked={!trackingPaused}
            onChange={(e) => void setTracking(e.target.checked)}
          />
          <span className="switch-track" aria-hidden="true" />
        </label>
      </div>
      <hr />
      {problem ? (
        <p className="upload-row upload-problem" aria-live="polite">
          <AlertCircleIcon />
          <span>
            <strong>{waiting}</strong> <span>{problem}</span>
          </span>
        </p>
      ) : (
        <p className="upload-row" aria-live="polite">
          <CheckCircleIcon />
          <span>{waiting}</span>
        </p>
      )}
      <FailedItems items={failedItems} />
    </section>
  );
}

export default StatusCard;
