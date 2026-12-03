// Hand-written mirrors of the response schemas in docs/design/api/openapi.yaml
// that SyncClient reads. Request bodies are checked against the spec in tests (R-25).
import type { ConsentRecord, UserSettings } from './types';

/** `Problem.code` in the API spec. */
export type ProblemCode =
  | 'UNAUTHENTICATED'
  | 'SIGNUP_CLOSED'
  | 'CONSENT_REQUIRED'
  | 'NOT_FOUND'
  | 'TRACKING_PAUSED'
  | 'PAYLOAD_TOO_LARGE'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'UNAVAILABLE';

/** `Problem` (RFC 9457). Branch on `code`, never on `title` or `detail` (R-11). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: ProblemCode;
  detail?: string;
  errors?: Array<{ location: string; message: string }>;
}

/** `UserSettings` as the server sends it. */
export interface ServerUserSettings extends UserSettings {
  updatedAt: string;
}

/** `UserSettingsUpdate`. */
export type UserSettingsUpdate = Partial<Omit<UserSettings, 'archiveGeneration'>>;

/** `ConsentInput`. */
export type ConsentInput = Pick<ConsentRecord, 'consentVersion' | 'allowedTypes'>;

/** The response of `getConsent`: the active record, or null when there is none (BAC-59 R-22). */
export interface ConsentState {
  active: (ConsentRecord & { id: string }) | null;
}

export type RejectReason = 'STALE_GENERATION' | 'CONTENT_TYPE_NOT_ALLOWED' | 'SITE_EXCLUDED';

/** `UploadResponse`. */
export interface UploadResponse {
  acceptedIds: string[];
  rejected: Array<{ clientItemId: string; reason: RejectReason }>;
  archiveGeneration: number;
}
