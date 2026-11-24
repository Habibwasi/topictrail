// Switches for privacy-page controls whose endpoints are not merged yet (BAC-59 R-13, R-14).
// While a switch is false the dashboard never calls that endpoint.

/** `GET /v1/export` (BAC-44). */
export const EXPORT_AVAILABLE: boolean = false
/** `DELETE /v1/account` (BAC-42, PR #52). */
export const ACCOUNT_DELETE_AVAILABLE: boolean = false
/** `GET /v1/me` (BAC-42, PR #52). The account section uses the Firebase email until then. */
export const ME_AVAILABLE: boolean = false
