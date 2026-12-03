# BAC-28: validation plan

Status: working draft.

| Requirement | Evidence |
| --- | --- |
| R1 | Fresh local Compose start, API health check, and successful database connection. |
| R2 | Apply migrations on empty PostgreSQL and inspect all five tables. |
| R3 | Verify defaults and reject a second active consent while allowing historical revoked consent. |
| R4 | Reject a cross-owner event and verify same-owner insertion and parent deletion behavior. |
| R5 | Downgrade and reapply migrations; run project lint/tests and CI. |
| R6 | Review diff and runtime configuration for prohibited out-of-scope additions. |
| R7 | `test_receipts_remember_every_capture_id_and_stay_with_the_owner`: two ids per URL, duplicate id refused, cross-owner refused, cascade on user deletion. |

Also test explicit nulls in required columns and WATCH_RATIO duration, positive duration, case-insensitive email uniqueness, one active consent, owner-scoped URL and client-ID uniqueness, and preservation of another user's records after deletion. Check the PostgreSQL catalog for the required constraints, extensions and types. Exercise upgrade, repeated execution, downgrade to base and re-upgrade on a pinned PostgreSQL version. Decide separately where ratio equality is enforced; avoid relying on floating-point exact equality.

Use synthetic records only. PostgreSQL integration tests (version 14 at the time; 16 since BAC-54, 2026-11-17) exercise repeatable upgrade, reversal, transaction rollback, migration checksum changes (a line-ending-only difference is not a change, since 2026-12-03), concurrent first upgrades, consent, defaults, same-owner references, invalid numbers and user cascades. A CI PostgreSQL service runs the same tests; a separate CI job builds Compose, applies migrations twice and checks the API health and database tables. These checks do not prove access isolation, authentication or encryption.

