# BAC-28: Backend and database requirements

Status: working draft. Source: Linear BAC-28, current WebApp schema, API contract.

- R1: Provide a local FastAPI and PostgreSQL environment using Docker Compose, without committing credentials.
- R2: Provide versioned migrations for users, user_settings, consent_records, content_items and engagement_events, reflecting the WebApp schema.
- R3: Default tracking to paused and archive generation to zero. Enforce at most one active consent per user.
- R4: Enforce same-owner links between each engagement event and its content item, with appropriate cascades. This is referential integrity, not proof of read/write access isolation.
- R5: Verify migrations, reversal, defaults and same-owner referential constraints using synthetic data. Access isolation remains separate work. Existing API checks must remain green.
- R6: Do not implement cloud provisioning, authentication, key management, capture or upload. These belong to separate issues.

Open integration points before finalising the migration: map the verified Firebase issuer and subject to an internal UUID using a unique identity pair, never email as the identity key; agree whether account creation waits for BAC-29 key provisioning or stores an explicitly unprovisioned pair of nullable key fields. Never use placeholder keys. Final capture fields and defaults depend on BAC-39. Current diagram is a design, not proof that encryption or row-level security is operational. Decide and test a non-owner application role and transaction-local identity context if implementing PostgreSQL RLS; otherwise clearly defer access isolation to BAC-31 and do not claim tenant isolation from foreign keys.

The API permits multiple distinct capture IDs for one deduplicated URL and promises retry safety for each; one ID on the content row alone cannot preserve all receipts. Coordinate a receipt/mapping design with BAC-33 rather than claiming those unique constraints provide full idempotency.

Integration review, 3 November: BAC-32 PRs #15 and #16 propose per-Firebase-user queues and server identity from a verified bearer token, with no client-supplied user ID. These PRs remain open. BAC-28 must not infer ownership from email or trust a user ID supplied by the client. The BAC-31 verifier must provide a verified issuer/subject identity that the server maps to the internal owner before any database operation. The proposed migration of previously unowned extension data to the first signed-in account also needs a privacy review; a sign-in alone does not establish who originally created that data.

The pending BAC-39 default decisions and BAC-32 proposals do not settle key provisioning, the database access-control mechanism, or the receipt model. Test users and synthetic keys are permitted in isolated local tests only; the current draft does not provide authentication, encryption or tenant access isolation.

Integration decisions, 8 November (proposed by the reviewer, for Samuel and Habib to confirm):
- R7: `upload_receipts(user_id, client_item_id, content_item_id)` records every accepted capture id, so a retry of any id is recognised even when several ids share one deduplicated URL. The upload service (BAC-33) inserts the receipt in the same transaction as the item/event and treats a primary-key conflict as already accepted.
- Account creation (BAC-31/33 code, not this migration): derive the internal user id from the verified issuer and subject (for example UUIDv5), call `provision_user` (idempotent since BAC-29 review fixes), then `INSERT ... ON CONFLICT (oauth_provider, oauth_subject) DO NOTHING` and read the winning row. A retry after a crash then reuses the same id and KEK; the losing request's wrapped keys are discarded. Never use email as the identity key. Keep both key columns NOT NULL; no placeholder keys.
- Account deletion: set `deletion_requested_at`, destroy the KEK (`destroy_user_key`), then delete the row; both steps are safe to repeat. A user row whose KEK is destroyed is unreadable and must be treated as deleted.
