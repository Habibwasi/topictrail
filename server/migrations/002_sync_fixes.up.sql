-- BAC-33: match the API contract.
-- The API and BAC-39 say `description` (titles and descriptions only, never page text).
ALTER TABLE content_items RENAME COLUMN text TO description;
-- `continuationTimeSec` defaults to 5 (BAC-39). The server also sets it explicitly.
ALTER TABLE user_settings ALTER COLUMN continuation_time_sec SET DEFAULT 5;
