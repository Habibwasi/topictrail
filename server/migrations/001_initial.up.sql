-- BAC-28 draft: local development schema. Apply transactionally.
-- Authentication, RLS policies and encryption are separate work; do not use with real data.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE TYPE content_type AS ENUM ('VIDEO', 'ARTICLE');
CREATE TYPE source_platform AS ENUM ('YOUTUBE', 'WEB');
CREATE TYPE engagement_metric AS ENUM ('WATCH_RATIO', 'DWELL', 'SCROLL_DEPTH');

CREATE TABLE users (
    id uuid PRIMARY KEY,
    email citext NOT NULL UNIQUE,
    oauth_provider text NOT NULL,
    oauth_subject text NOT NULL,
    wrapped_data_key bytea NOT NULL,
    kms_key_name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    deletion_requested_at timestamptz,
    UNIQUE (oauth_provider, oauth_subject)
);

CREATE TABLE user_settings (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    engagement_threshold real NOT NULL DEFAULT 0.1 CHECK (engagement_threshold BETWEEN 0 AND 1),
    continuation_time_sec integer NOT NULL CHECK (continuation_time_sec >= 0),
    excluded_sites text[] NOT NULL DEFAULT '{}',
    tracking_paused boolean NOT NULL DEFAULT true,
    archive_generation bigint NOT NULL DEFAULT 0 CHECK (archive_generation >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consent_records (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consent_version text NOT NULL,
    allowed_types content_type[] NOT NULL CHECK (cardinality(allowed_types) > 0 AND array_position(allowed_types, NULL) IS NULL),
    given_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (revoked_at IS NULL OR revoked_at >= given_at)
);
CREATE UNIQUE INDEX consent_one_active_per_user ON consent_records(user_id) WHERE revoked_at IS NULL;

CREATE TABLE content_items (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_item_id uuid NOT NULL,
    platform source_platform NOT NULL,
    platform_item_id text,
    url_hash bytea NOT NULL,
    source_url bytea NOT NULL,
    title bytea NOT NULL,
    text bytea,
    content_type content_type NOT NULL,
    engagement_score real NOT NULL CHECK (engagement_score >= 0 AND engagement_score < 'Infinity'::real),
    captured_at timestamptz NOT NULL,
    last_captured_at timestamptz NOT NULL,
    UNIQUE (user_id, id),
    UNIQUE (user_id, client_item_id),
    UNIQUE (user_id, url_hash)
);

CREATE TABLE engagement_events (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_item_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL,
    metric engagement_metric NOT NULL,
    observed_value real NOT NULL CHECK (observed_value >= 0 AND observed_value < 'Infinity'::real),
    threshold_value real NOT NULL CHECK (threshold_value >= 0 AND threshold_value < 'Infinity'::real),
    rule_version text NOT NULL,
    watched_seconds real CHECK (watched_seconds >= 0 AND watched_seconds < 'Infinity'::real),
    video_duration_seconds real CHECK (video_duration_seconds > 0 AND video_duration_seconds < 'Infinity'::real),
    active_dwell_seconds real CHECK (active_dwell_seconds >= 0 AND active_dwell_seconds < 'Infinity'::real),
    scroll_depth_ratio real CHECK (scroll_depth_ratio BETWEEN 0 AND 1),
    FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE,
    CHECK (metric <> 'WATCH_RATIO' OR (watched_seconds IS NOT NULL AND video_duration_seconds IS NOT NULL AND video_duration_seconds > 0))
);

-- One row per accepted capture id. The API promises retry safety for every clientItemId, but
-- content_items keeps one row per deduplicated URL, so it cannot remember all ids. A retry looks
-- up the receipt and does not add another engagement event.
CREATE TABLE upload_receipts (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_item_id uuid NOT NULL,
    content_item_id uuid NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, client_item_id),
    FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE
);
