-- The tags of each website. Owned by Allocations. Other contexts read this view, not the table.
CREATE OR REPLACE VIEW v_website_tags AS
SELECT website_id, tag_id
FROM website_tags;
