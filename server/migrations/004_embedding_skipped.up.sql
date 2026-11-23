-- BAC-45 (PR #48 review): remember items the embedding job can never process (destroyed key,
-- undecryptable item, blank title), so the sweep (R-9) stops picking them. Holds the
-- embedding_model_version the job ran with; a newer version makes the item eligible again.
ALTER TABLE content_items ADD COLUMN embedding_skipped_version text;
