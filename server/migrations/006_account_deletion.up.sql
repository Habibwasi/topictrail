-- BAC-42 R-9: identities whose account was deleted in the last 24 h.
-- `identity_hash` = HMAC-SHA256(TOPICTRAIL_IDENTITY_PEPPER, issuer || 0x00 || uid), never the raw
-- Firebase UID. A request whose token was verified just before the Firebase account was deleted
-- must not recreate the account; after 24 h no valid token for the identity can exist.
CREATE TABLE deleted_identities (
    identity_hash bytea PRIMARY KEY CHECK (octet_length(identity_hash) = 32),
    deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deleted_identities_deleted_at ON deleted_identities (deleted_at);
-- The reconciler (R-8) looks for accounts whose deletion has not finished.
CREATE INDEX users_deletion_requested ON users (deletion_requested_at)
    WHERE deletion_requested_at IS NOT NULL;
