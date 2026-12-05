-- The column comes back empty; the removed values are not restored (BAC-88 R-5).
ALTER TABLE content_items ADD COLUMN platform_item_id text;
