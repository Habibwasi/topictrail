-- BAC-58: one summary per topic and the items it cites (R-1 to R-3).
-- overview and sections are AES-GCM ciphertexts (BAC-29) bound to
-- (user_id, 'summaries', id, field); sections is the JSON of BAC-17 plan §4.
CREATE TABLE summaries (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic_id uuid NOT NULL,
    overview bytea NOT NULL,
    sections bytea NOT NULL,
    model_version text NOT NULL,
    is_stale boolean NOT NULL DEFAULT false,
    generated_at timestamptz NOT NULL,
    FOREIGN KEY (user_id, topic_id) REFERENCES topics(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, topic_id),  -- one summary per topic
    UNIQUE (user_id, id)
);

CREATE TABLE summary_sources (
    user_id uuid NOT NULL,
    summary_id uuid NOT NULL,
    content_item_id uuid NOT NULL,
    position smallint NOT NULL CHECK (position >= 0),  -- S order, so sources[] keeps it
    source_timestamp_sec real CHECK (source_timestamp_sec >= 0),
    PRIMARY KEY (user_id, summary_id, content_item_id),
    FOREIGN KEY (user_id, summary_id) REFERENCES summaries(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE
);

-- Storage-only: set while a summary is wanted and not yet built (R-7, R-11, R-12).
ALTER TABLE topics ADD COLUMN summary_requested_at timestamptz;
