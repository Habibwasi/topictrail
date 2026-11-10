# BAC-28: Backend and database requirements

Status: working draft. Source: Linear BAC-28, current WebApp schema, API contract.

- R1: Provide a local FastAPI and PostgreSQL environment using Docker Compose, without committing credentials.
- R2: Provide versioned migrations for users, user_settings, consent_records, content_items and engagement_events, reflecting the WebApp schema.
- R3: Default tracking to paused and archive generation to zero. Enforce at most one active consent per user.
- R4: Enforce same-owner links between each engagement event and its content item, with appropriate cascades. This is referential integrity, not proof of read/write access isolation.
- R5: Verify migrations, reversal, defaults and same-owner referential constraints using synthetic data. Access isolation remains separate work. Existing API checks must remain green.
- R6: Do not implement cloud provisioning, authentication, key management, capture or upload. These belong to separate issues.
- R7: Record every accepted capture id in `upload_receipts` so a retry of any `client_item_id` is recognised even when several ids share one deduplicated URL (see Integration contract).

## Integration contract

- The authentication service verifies the Firebase token and maps the verified issuer and subject to the internal user through the unique `(oauth_provider, oauth_subject)` pair. Store the verified issuer in `oauth_provider`; do not use email or a client-supplied user ID as proof of identity. The current unique email constraint must be revisited before supporting multiple identities with the same email.
- Account creation generates a fresh random internal UUID, provisions its key and inserts both non-null key fields with the user. The account service must serialize creation and deletion for the same verified identity. It must handle failures and ambiguous commits safely: never destroy a key that could belong to a committed account, and reconcile orphaned keys after crashes. A new registration after deletion needs a new UUID and key. This workflow is future BAC-31/33 work, not implemented here.
- `upload_receipts(user_id, client_item_id, content_item_id)` records each accepted capture ID, including multiple IDs for one deduplicated URL. BAC-33 must insert the receipt with the corresponding item/event in the same transaction and handle retries safely; this migration alone does not implement upload idempotency.
- Account deletion must prevent new work and drain in-flight requests before key destruction and row deletion. Production KMS, access isolation, recovery from partial failures and deletion are separate implementation and validation tasks.
- BAC-39 capture fields and defaults remain subject to its review. Foreign keys provide referential integrity, not access authorization. Use only synthetic data until authentication, encryption and tenant isolation are implemented and verified.
