-- BAC-41 R-17: the dashboard lists a user's items newest first, a page at a time.
CREATE INDEX content_items_user_captured ON content_items (user_id, captured_at DESC, id DESC);
