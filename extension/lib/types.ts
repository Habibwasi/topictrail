// Hand-written mirrors of the schemas in docs/design/api/openapi.yaml.

/** `ContentType` in the API spec. */
export type ContentType = 'VIDEO' | 'ARTICLE';
export const CONTENT_TYPES: readonly ContentType[] = ['VIDEO', 'ARTICLE'];

/** `Platform` in the API spec. */
export type Platform = 'YOUTUBE' | 'WEB';

/** `EngagementEventInput` in the API spec. */
export interface EngagementEventInput {
  occurredAt: string;
  metric: 'WATCH_RATIO' | 'DWELL' | 'SCROLL_DEPTH';
  observedValue: number;
  thresholdValue: number;
  ruleVersion: string;
  watchedSeconds?: number;
  videoDurationSeconds?: number;
  activeDwellSeconds?: number;
  scrollDepthRatio?: number;
}

/** `UserSettings` in the API spec, without the server-only `updatedAt`. */
export interface UserSettings {
  engagementThreshold: number;
  continuationTimeSec: number;
  excludedSites: string[];
  trackingPaused: boolean;
  archiveGeneration: number;
}

/** The capture fields a caller gives to `savePending`. */
export interface CaptureFields {
  platform: Platform;
  platformItemId?: string;
  sourceUrl: string;
  title: string;
  description?: string;
  contentType: ContentType;
  capturedAt: string;
  events: EngagementEventInput[];
}

/** `UploadItem` in the API spec. */
export interface PendingItem extends CaptureFields {
  clientItemId: string;
  archiveGeneration: number;
}

/** `ConsentRecord` in the API spec, without the server-assigned `id`. */
export interface ConsentRecord {
  consentVersion: string;
  allowedTypes: ContentType[];
  givenAt: string;
  revokedAt?: string | null;
}

/** The local consent record plus whether the server knows it yet (R-6). */
export interface StoredConsent {
  record: ConsentRecord;
  synced: boolean;
}

// ---- Local-only types (BAC-32), not part of the API ----

/** The signed-in Firebase user. `uid` keys the per-account storage (BAC-32 R-6). */
export interface Account {
  uid: string;
  email: string;
}

/** A sign-in that waits for the user's answer to the switch warning (BAC-32 R-7). */
export interface PendingSwitch {
  account: Account;
  previous: Account;
  waiting: number;
}

/** An item the server keeps refusing as invalid, moved out of the queue (BAC-32 R-15). */
export interface FailedItem {
  item: PendingItem;
  failedAt: string;
}

/** Why the last sync stopped. Shown in the popup; never contains captured content. */
export type SyncErrorCode =
  | 'NOT_CONFIGURED'
  | 'SESSION_EXPIRED'
  | 'CONSENT_REQUIRED'
  | 'TRACKING_PAUSED'
  | 'RATE_LIMITED'
  | 'SERVER'
  | 'NETWORK'
  | 'UNEXPECTED';

/** Per-account sync bookkeeping (BAC-32 R-14, R-17). */
export interface SyncState {
  /** A local `trackingPaused` change waits for `PATCH /v1/settings`. */
  settingsDirty: boolean;
  /** Failed syncs in a row; drives the growing delay. */
  failures: number;
  /** Epoch ms before which automatic triggers wait, or null. */
  nextAttemptAt: number | null;
  lastSyncAt: string | null;
  lastError: SyncErrorCode | null;
  /** The server settings' `updatedAt` last seen by this device (BAC-59 R-24). */
  serverUpdatedAt: string | null;
  /** `serverUpdatedAt` when the unpushed pause choice was made; null if the device had never seen the server's settings. */
  settingsBaseUpdatedAt: string | null;
  /** A pause from this device was pushed although the server's settings changed meanwhile; the popup says so (BAC-59 R-24). */
  pauseOverrodeRemote: boolean;
}
