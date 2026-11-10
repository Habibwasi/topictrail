import { ExtensionStorage } from '../lib/extensionStorage';
import type { Account, CaptureFields } from '../lib/types';

export const ALICE: Account = { uid: 'uid-alice', email: 'alice@example.com' };
export const BOB: Account = { uid: 'uid-bob', email: 'bob@example.com' };

/** Makes `account` the active one, as a finished sign-in does. */
export async function signInAs(account: Account = ALICE): Promise<void> {
  await ExtensionStorage.setActiveAccount(account);
}

export function capture(n = 0): CaptureFields {
  return {
    platform: 'WEB',
    sourceUrl: `https://example.com/${n}`,
    title: `Page ${n}`,
    contentType: 'ARTICLE',
    capturedAt: new Date(2026, 0, 1, 0, 0, n).toISOString(),
    events: [
      {
        occurredAt: new Date(2026, 0, 1).toISOString(),
        metric: 'DWELL',
        observedValue: 30,
        thresholdValue: 20,
        ruleVersion: 'dwell-v1',
      },
    ],
  };
}
