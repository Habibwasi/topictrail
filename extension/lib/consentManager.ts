import { CONSENT_VERSION } from './consentVersion';
import { ExtensionStorage } from './extensionStorage';
import { CONTENT_TYPES, type ContentType, type StoredConsent } from './types';

/** True when `stored` is an unrevoked record for the current consent version (R-4, R-7). */
export function isActive(stored: StoredConsent | null): stored is StoredConsent {
  return !!stored && stored.record.consentVersion === CONSENT_VERSION && !stored.record.revokedAt;
}

export const ConsentManager = {
  /**
   * Saves the user's choice. Returns false if no valid type was chosen.
   * Does not turn tracking on (R-3).
   */
  async requestOptIn(allowedTypes: ContentType[]): Promise<boolean> {
    const valid = allowedTypes.length > 0 && allowedTypes.every((t) => CONTENT_TYPES.includes(t));
    if (!valid) return false;
    // Renewed consent is also a fresh choice: never inherit an old ON toggle (paused in the same step).
    await ExtensionStorage.giveConsent({
      record: {
        consentVersion: CONSENT_VERSION,
        allowedTypes: [...new Set(allowedTypes)],
        givenAt: new Date().toISOString(),
        revokedAt: null,
      },
      synced: false, // BAC-32 sends it with sendConsent
    });
    return true;
  },

  async hasActiveConsent(): Promise<boolean> {
    return isActive(await ExtensionStorage.getConsent());
  },

  async isAllowed(contentType: ContentType): Promise<boolean> {
    const stored = await ExtensionStorage.getConsent();
    return isActive(stored) && stored.record.allowedTypes.includes(contentType);
  },

  /**
   * Withdraws consent, pauses tracking and deletes the pending queue (R-5), in one locked step
   * for the account that is signed in now. It does not ask: the popup shows the warning first (R-26).
   */
  async revoke(): Promise<void> {
    await ExtensionStorage.withdrawConsent();
  },
};
