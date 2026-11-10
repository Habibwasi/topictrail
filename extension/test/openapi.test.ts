import { expect, test } from 'vitest';
import { schemaErrors } from './openapi';

test('the spec validator accepts a good upload and rejects a bad one', () => {
  const item = {
    clientItemId: '3f1c9a52-8a4e-4b8e-9a0e-2a7d5d1e6b11',
    archiveGeneration: 0,
    platform: 'WEB',
    sourceUrl: 'https://example.com/a',
    title: 'A',
    contentType: 'ARTICLE',
    capturedAt: '2026-10-30T14:05:00Z',
    events: [{ occurredAt: '2026-10-30T14:05:00Z', metric: 'DWELL', observedValue: 30, thresholdValue: 20, ruleVersion: 'dwell-v1' }],
  };
  expect(schemaErrors('UploadRequest', { items: [item] })).toBeNull();
  expect(schemaErrors('UploadRequest', { items: [{ ...item, title: '' }] })).not.toBeNull();
  expect(schemaErrors('UploadRequest', { items: [{ ...item, userId: 'x' }] })).not.toBeNull();
  expect(schemaErrors('UploadRequest', { items: [{ ...item, platform: 'YOUTUBE' }] })).not.toBeNull();
  expect(schemaErrors('UserSettingsUpdate', { trackingPaused: true })).toBeNull();
  expect(schemaErrors('UserSettingsUpdate', { archiveGeneration: 3 })).not.toBeNull();
  expect(schemaErrors('ConsentInput', { consentVersion: 'v', allowedTypes: ['VIDEO'] })).toBeNull();
});
