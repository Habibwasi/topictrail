// Build-time variables (see .env.example). All optional: an unset value turns the feature off.
interface ImportMetaEnv {
  readonly WXT_API_BASE_URL?: string;
  /** The dashboard, never captured as an article (BAC-49 Decision 10). */
  readonly WXT_DASHBOARD_URL?: string;
  readonly WXT_FIREBASE_API_KEY?: string;
  readonly WXT_FIREBASE_AUTH_DOMAIN?: string;
  readonly WXT_FIREBASE_PROJECT_ID?: string;
  readonly WXT_GOOGLE_OAUTH_CLIENT_ID?: string;
  /** Development builds only (BAC-32 R-20). Removed from production builds. */
  readonly WXT_DEV_TEST_ID_TOKEN?: string;
}
