// Privacy API calls and the pure rules behind the privacy page (BAC-59 R-2, R-5 to R-12, R-26 to R-29).
import { ApiError, apiDownload, apiRequest, apiStatus } from './api'

export interface Account {
  id: string
  email: string
  createdAt: string
}

export interface UserSettings {
  trackingPaused: boolean
  excludedSites: string[]
  archiveGeneration: number
  updatedAt: string
}

export interface ConsentRecord {
  id: string
  consentVersion: string
  allowedTypes: string[]
  givenAt: string
}

export interface DeleteResult {
  deletedCount: number
  archiveGeneration: number
}

export type SettingsUpdate = Partial<Pick<UserSettings, 'trackingPaused' | 'excludedSites'>>
export type DeleteRequest = { from: string; to: string } | { all: true }

export const MAX_EXCLUDED_SITES = 500

// Copied from the `UserSettings.excludedSites` default in docs/design/api/openapi.yaml.
// Only used to say in R-7's confirmation that a site was excluded by default.
export const DEFAULT_EXCLUDED_SITES: readonly string[] = [
  'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'mail.yahoo.com', 'mail.proton.me',
  'danskebank.dk', 'nordea.dk', 'jyskebank.dk', 'sydbank.dk', 'nykredit.dk', 'lunar.app', 'mobilepay.dk', 'paypal.com',
  'mitid.dk', 'borger.dk', 'e-boks.dk', 'mit.dk', 'skat.dk', 'sundhed.dk',
  'accounts.google.com', 'myaccount.google.com', 'vault.bitwarden.com', 'my.1password.com',
]

export const getSettings = (idToken: string) => apiRequest(idToken, '/settings', { guard: isSettings })
export const updateSettings = (idToken: string, update: SettingsUpdate) =>
  apiRequest(idToken, '/settings', { method: 'PATCH', body: update, guard: isSettings })
export const getConsent = (idToken: string) => apiRequest(idToken, '/consent', { guard: isConsentState })
export const revokeConsent = (idToken: string) => apiRequest(idToken, '/consent', { method: 'DELETE', guard: isSettings })
export const deleteItem = (idToken: string, itemId: string) =>
  apiRequest(idToken, `/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' })
export const deleteItems = (idToken: string, request: DeleteRequest) =>
  apiRequest(idToken, '/items/delete', { method: 'POST', body: request, guard: isDeleteResult })

// Export and account (R-26 to R-29)
export const EXPORT_FALLBACK_NAME = 'topictrail-export.json'
export const exportData = (idToken: string) => apiDownload(idToken, '/export', EXPORT_FALLBACK_NAME)
export const getMe = (idToken: string) => apiRequest(idToken, '/me', { guard: isAccount })

/**
 * R-29: `DELETE /v1/account`, decided by the status. Only `202` is accepted (whatever the body);
 * a `401` with code `ACCOUNT_DELETED` (BAC-42 R-17) means the account is already marked or
 * deleted, so it counts as deleted too. Any other `401` is a refused token and is rethrown. Any
 * other 2xx (e.g. a misrouted `200`) is thrown as `UNEXPECTED_STATUS`.
 */
export async function deleteAccount(idToken: string): Promise<void> {
  let status: number
  try {
    status = await apiStatus(idToken, '/account', 'DELETE')
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && error.code === 'ACCOUNT_DELETED') return
    throw error
  }
  if (status !== 202) throw new ApiError(status, 'UNEXPECTED_STATUS')
}

type Fields = Record<string, unknown>
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

function isSettings(value: unknown): value is UserSettings {
  return isRecord(value) && typeof value.trackingPaused === 'boolean' && isStringArray(value.excludedSites)
    && Number.isInteger(value.archiveGeneration) && typeof value.updatedAt === 'string'
}

function isConsentRecord(value: unknown): value is ConsentRecord {
  return isRecord(value) && typeof value.id === 'string' && typeof value.consentVersion === 'string'
    && isStringArray(value.allowedTypes) && typeof value.givenAt === 'string'
}

function isConsentState(value: unknown): value is { active: ConsentRecord | null } {
  return isRecord(value) && (value.active === null || isConsentRecord(value.active))
}

function isDeleteResult(value: unknown): value is DeleteResult {
  return isRecord(value) && Number.isInteger(value.deletedCount) && (value.deletedCount as number) >= 0
    && Number.isInteger(value.archiveGeneration)
}

function isAccount(value: unknown): value is Account {
  return isRecord(value) && typeof value.id === 'string' && typeof value.email === 'string'
    && typeof value.createdAt === 'string' && !Number.isNaN(Date.parse(value.createdAt))
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** R-5: the server's `normalize_host` rule, applied to a host or a URL typed by the user. */
export function normalizeHost(input: string): { host: string } | { error: 'invalid' } {
  const trimmed = input.trim()
  if (!trimmed) return { error: 'invalid' }
  // Scheme detection is the literal `://`, so `example.com:8443` is a host and port.
  // Without a scheme an `@` is refused: `user@bank.com` or `mailto:x@bank.com` is not `bank.com`.
  const isUrl = trimmed.includes('://')
  if (!isUrl && trimmed.includes('@')) return { error: 'invalid' }
  let url: URL
  try {
    url = new URL(isUrl ? trimmed : `http://${trimmed}`)
  } catch {
    return { error: 'invalid' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'invalid' }
  // URL gives a lower-case ASCII host without credentials, port, path, query or fragment.
  let host = url.hostname
  host = host.replace(/\.+$/, '')
  if (!host || host.length > 253 || !host.split('.').every((label) => LABEL.test(label))) return { error: 'invalid' }
  return { host }
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** R-10, Decision 5: [first day 00:00, day after the last day 00:00) in local time, as UTC instants. */
export function dayRangeToInstants(fromDay: string, toDay: string): { from: string; to: string } | { error: 'missing' | 'order' } {
  const first = DAY.exec(fromDay)
  const last = DAY.exec(toDay)
  if (!first || !last) return { error: 'missing' }
  if (fromDay > toDay) return { error: 'order' }
  return {
    from: new Date(Number(first[1]), Number(first[2]) - 1, Number(first[3])).toISOString(),
    to: new Date(Number(last[1]), Number(last[2]) - 1, Number(last[3]) + 1).toISOString(),
  }
}
