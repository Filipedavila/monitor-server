-- The websites of each directory. Owned by Allocations. Other contexts read this view.
-- UNION takes the websites with at least one of the tags of the directory, INTERSECTION only
-- those with all of them. Removed websites are left out.
CREATE OR REPLACE VIEW v_directory_website AS
SELECT dt.directory_id, wt.website_id
FROM directory_tags dt
JOIN directories d ON d.id = dt.directory_id
JOIN (
    SELECT directory_id, COUNT(DISTINCT tag_id) AS total_tags
    FROM directory_tags
    GROUP BY directory_id
) t ON t.directory_id = dt.directory_id
JOIN website_tags wt ON wt.tag_id = dt.tag_id
JOIN websites w ON w.id = wt.website_id AND w.deleted_at IS NULL
GROUP BY dt.directory_id, wt.website_id, d.tag_matching_strategy, t.total_tags
HAVING d.tag_matching_strategy = 'UNION' OR COUNT(DISTINCT wt.tag_id) = t.total_tags;
