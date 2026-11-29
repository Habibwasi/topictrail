-- BAC-57: topics and which items belong to them (R-1 to R-3).
-- name is an AES-GCM ciphertext (BAC-29) bound to (user_id, 'topics', id, 'name'); NULL while a
-- topic that lost a member waits for its rebuild, so a deleted item's words don't outlive it.
CREATE TYPE topic_assignment AS ENUM ('ALGORITHM', 'USER');

CREATE TABLE topics (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name bytea,
    algorithm text NOT NULL CHECK (algorithm IN ('bertopic', 'kmeans')),
    algorithm_version text NOT NULL,
    is_stale boolean NOT NULL DEFAULT false,
    stale_since timestamptz,  -- storage-only: when is_stale last turned true (R-19, R-21)
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (user_id, id)
);

CREATE TABLE topic_memberships (
    user_id uuid NOT NULL,
    topic_id uuid NOT NULL,
    content_item_id uuid NOT NULL,
    score real NOT NULL CHECK (score BETWEEN 0 AND 1),
    assigned_by topic_assignment NOT NULL DEFAULT 'ALGORITHM',
    created_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, topic_id, content_item_id),
    FOREIGN KEY (user_id, topic_id) REFERENCES topics(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, content_item_id)  -- at most one topic per item
);
-- The primary key's leading (user_id, topic_id) serves the topicId filter (R-2).

-- Storage-only: the input fingerprint of the last successful regroup, and the TOPICS_VERSION
-- for which a regroup can never succeed (destroyed key), so the sweep leaves that user alone.
ALTER TABLE users ADD COLUMN topics_built_version text, ADD COLUMN topics_skipped_version text;
