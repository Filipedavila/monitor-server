-- Which websites each user can reach: assigned to the user, or to one of their teams.
-- Owned by Allocations. Other contexts read this view, not the tables behind it.
CREATE OR REPLACE VIEW v_user_website_access AS
SELECT uw.user_id, uw.website_id
FROM users_websites uw
UNION
SELECT tm.user_id, tw.website_id
FROM team_websites tw
JOIN team_member tm ON tm.team_id = tw.team_id;
