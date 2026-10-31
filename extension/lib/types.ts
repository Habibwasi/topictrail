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
