-- BAC-45: chunks of each item's title and description, with their embeddings (R-1, R-2).
-- text, embedding and embedding_bin are AES-GCM ciphertexts (BAC-29), bound to
-- (user_id, 'content_chunks', id, field). content_fingerprint is an HMAC under the user's key.
CREATE TYPE chunk_origin AS ENUM ('TITLE', 'DESCRIPTION');

CREATE TABLE content_chunks (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_item_id uuid NOT NULL,
    position integer NOT NULL CHECK (position >= 0),
    text_origin chunk_origin NOT NULL,
    text bytea NOT NULL,
    content_fingerprint text NOT NULL,
    embedding bytea,
    embedding_bin bytea,
    embedding_model text,
    embedding_model_version text,
    embedding_dim integer CHECK (embedding_dim > 0),
    embedded_at timestamptz,
    FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, content_item_id, position),
    UNIQUE (user_id, id),
    -- The embedding and its description are written together or not at all.
    CHECK (
        (embedding IS NULL AND embedding_bin IS NULL AND embedding_model IS NULL
         AND embedding_model_version IS NULL AND embedding_dim IS NULL AND embedded_at IS NULL)
        OR
        (embedding IS NOT NULL AND embedding_bin IS NOT NULL AND embedding_model IS NOT NULL
         AND embedding_model_version IS NOT NULL AND embedding_dim IS NOT NULL
         AND embedded_at IS NOT NULL)
    )
);
