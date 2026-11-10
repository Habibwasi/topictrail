ALTER TABLE user_settings ALTER COLUMN continuation_time_sec DROP DEFAULT;
ALTER TABLE content_items RENAME COLUMN description TO text;
