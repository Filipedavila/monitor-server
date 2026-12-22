-- The top websites are computed by mv_global_statistics
CREATE OR REPLACE VIEW accessibility.v_top_3_global_websites AS
SELECT top_websites AS topWebsites
FROM accessibility.global_statistics;

CREATE OR REPLACE VIEW accessibility.v_global_summary AS
SELECT
    s.score AS score,
    s.websitesCount AS websitesCount,
    s.directoriesCount AS directoriesCount,
    s.entitiesCount AS entitiesCount,
    s.pagesCount AS pagesCount,
    s.recentPageDate AS recentPageDate,
    s.oldestPageDate AS oldestPageDate,
    w.topWebsites AS topWebsites,
    r.topErrors AS topErrors,
    r.topBestPractices AS topBestPractices,
    c.conformanceSummary AS conformanceSummary
FROM accessibility.v_global_stats AS s
CROSS JOIN accessibility.v_top_3_global_websites AS w
CROSS JOIN accessibility.v_rules_global_top_summary AS r
CROSS JOIN accessibility.v_conformance_global_summary AS c;