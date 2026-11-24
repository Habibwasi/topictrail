// Switches for privacy-page controls by endpoint (BAC-59 R-14, R-31).
// While a switch is false the dashboard never calls that endpoint.

/**
 * `GET /v1/export` (BAC-44, PR #69). Turned on by whichever of #69 and the BAC-59 export
 * code merges second (R-31); `false` until #69 is on `main`.
 */
export const EXPORT_AVAILABLE: boolean = false
/** `DELETE /v1/account` (BAC-42, merged 2026-11-24). */
export const ACCOUNT_DELETE_AVAILABLE: boolean = true
/** `GET /v1/me` (BAC-42, merged 2026-11-24). Without it the account section uses the Firebase email. */
export const ME_AVAILABLE: boolean = true
