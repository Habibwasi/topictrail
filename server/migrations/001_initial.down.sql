-- BAC-28 draft: reverse only the objects owned by this migration.
DROP TABLE upload_receipts;
DROP TABLE engagement_events;
DROP TABLE content_items;
DROP TABLE consent_records;
DROP TABLE user_settings;
DROP TABLE users;
DROP TYPE engagement_metric;
DROP TYPE source_platform;
DROP TYPE content_type;
-- citext may be used by other schemas; leave the extension installed.
