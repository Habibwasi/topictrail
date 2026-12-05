-- BAC-88 R-5: the YouTube video ID is no longer stored in plain text. Since step 1 it is
-- taken from the encrypted address, so nothing reads this column. Clear it, then drop it;
-- `python -m app.vacuum_items` rewrites the table afterwards (it can't run in here).
UPDATE content_items SET platform_item_id = NULL WHERE platform_item_id IS NOT NULL;
ALTER TABLE content_items DROP COLUMN platform_item_id;
