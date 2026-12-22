-- directories_ids and institution_id are the ones at evaluation time and may change later:
-- to filter by the current ones, use institution_websites_dict.
DROP TABLE IF EXISTS evaluations;
CREATE TABLE evaluations (
    context LowCardinality(String),
    evaluation_id UInt32,
    directories_ids Array(UInt32), 
    institution_id UInt32,    
    website_id UInt32,
    page_id UInt32,
    evaluation_date DateTime,
    score Decimal32(2),
    rule_id LowCardinality(String), 
    count UInt32,
    rule_result LowCardinality(String),
    ruleset_version LowCardinality(String) DEFAULT '',
    INDEX ix_evaluation_id evaluation_id TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = MergeTree()
PARTITION BY (context, toYear(evaluation_date))
ORDER BY (context, website_id, rule_id, toDate(evaluation_date));

DROP VIEW IF EXISTS accessibility.mv_latest_page_evaluations;
DROP TABLE IF EXISTS accessibility.latest_page_evaluations;

CREATE TABLE accessibility.latest_page_evaluations (
    context LowCardinality(String),
    website_id UInt32,
    page_id UInt32,
    evaluation_id UInt32,
    evaluation_date DateTime,
    score Float32,
    aaa_error_count UInt32,
    aa_error_count UInt32,
    a_error_count UInt32,
    total_error_count UInt32,
    failed_rules Map(LowCardinality(String), UInt32),
    warning_rules Map(LowCardinality(String), UInt32),
    passed_rules Map(LowCardinality(String), UInt32),
    version UInt64 DEFAULT toUnixTimestamp64Milli(toDateTime64(evaluation_date, 3)),
    is_deleted UInt8 DEFAULT 0,
    INDEX ix_page page_id TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = ReplacingMergeTree(version)
ORDER BY (context, website_id, page_id)
SETTINGS index_granularity = 4096;


DROP VIEW IF EXISTS accessibility.mv_latest_page_evaluations;

CREATE MATERIALIZED VIEW accessibility.mv_latest_page_evaluations
TO accessibility.latest_page_evaluations
AS 
SELECT
    context,
    website_id,
    argMax(page_id, evaluation_date) AS page_id,
    evaluation_id,
    evaluation_date,
    score,
    
    -- Error counts by WCAG level
    countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'AAA' AND rule_result = 'failed') AS aaa_error_count,
    countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'AA' AND rule_result = 'failed') AS aa_error_count,
    countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'A' AND rule_result = 'failed') AS a_error_count,
    sumIf(count, rule_result = 'failed') AS total_error_count,

    -- rule_id -> sum of counts
    CAST(
        sumMap(
            if(rule_result = 'failed', [rule_id], CAST([], 'Array(LowCardinality(String))')),
            if(rule_result = 'failed', [count], CAST([], 'Array(UInt32)'))
        ),
        'Map(LowCardinality(String), UInt32)'
    ) AS failed_rules,

    CAST(
        sumMap(
            if(rule_result = 'warning', [rule_id], CAST([], 'Array(LowCardinality(String))')),
            if(rule_result = 'warning', [count], CAST([], 'Array(UInt32)'))
        ),
        'Map(LowCardinality(String), UInt32)'
    ) AS warning_rules,

    CAST(
        sumMap(
            if(rule_result = 'passed', [rule_id], CAST([], 'Array(LowCardinality(String))')),
            if(rule_result = 'passed', [count], CAST([], 'Array(UInt32)'))
        ),
        'Map(LowCardinality(String), UInt32)'
    ) AS passed_rules,
    toUInt64(toUnixTimestamp64Milli(toDateTime64(evaluation_date, 3))) AS version,
    toUInt8(0) AS is_deleted
FROM accessibility.evaluations
GROUP BY
    context,
    website_id,
    evaluation_id,
    evaluation_date,
    score;


DROP TABLE IF EXISTS evaluations_temp;
CREATE TABLE evaluations_temp (
    context LowCardinality(String),
    evaluation_id UInt32,
    directories_ids Array(UInt32),
    institution_id UInt32,
    website_id UInt32,
    page_id UInt32,
    evaluation_date DateTime,
    score Decimal32(2),
    rule_id LowCardinality(String), 
    count UInt32,
    rule_result LowCardinality(String),
    ruleset_version LowCardinality(String) DEFAULT '',
    updated_at DateTime DEFAULT now(),
    version UInt64 DEFAULT toUInt64(toUnixTimestamp64Milli(now64(3))),
    is_deleted UInt8 DEFAULT 0,
    is_migrated UInt8 DEFAULT 0,
    INDEX ix_evaluation_id evaluation_id TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = ReplacingMergeTree(version, is_deleted)
ORDER BY (context, website_id, page_id, evaluation_id, rule_id)
-- The consumer sends a token with each batch: without this setting it is ignored
SETTINGS non_replicated_deduplication_window = 100;


DROP TABLE IF EXISTS latest_page_evaluations_temp;
CREATE TABLE latest_page_evaluations_temp (
    context LowCardinality(String),
    website_id UInt32,
    page_id UInt32,
    evaluation_id UInt32,
    evaluation_date DateTime,
    score Float32,
    aaa_error_count UInt32,
    aa_error_count UInt32,
    a_error_count UInt32,
    total_error_count UInt32,
    failed_rules Map(LowCardinality(String), UInt32),
    warning_rules Map(LowCardinality(String), UInt32),
    passed_rules Map(LowCardinality(String), UInt32),
    INDEX ix_page page_id TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = MergeTree()
ORDER BY (context, website_id, page_id);


DROP VIEW IF EXISTS mv_latest_page_evaluations_temp;
CREATE MATERIALIZED VIEW mv_latest_page_evaluations_temp
REFRESH EVERY 90 SECOND
TO latest_page_evaluations_temp
AS
WITH per_evaluation AS (
    SELECT
        context,
        website_id,
        page_id,
        evaluation_id,
        evaluation_date,
        score,

        countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'AAA' AND rule_result = 'failed') AS aaa_error_count,
        countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'AA' AND rule_result = 'failed') AS aa_error_count,
        countIf(dictGet('rules_dict', 'wcag_level', rule_id) = 'A' AND rule_result = 'failed') AS a_error_count,
        sumIf(count, rule_result = 'failed') AS total_error_count,

        CAST(
            sumMap(
                if(rule_result = 'failed', [rule_id], CAST([], 'Array(LowCardinality(String))')),
                if(rule_result = 'failed', [count], CAST([], 'Array(UInt32)'))
            ),
            'Map(LowCardinality(String), UInt32)'
        ) AS failed_rules,

        CAST(
            sumMap(
                if(rule_result = 'warning', [rule_id], CAST([], 'Array(LowCardinality(String))')),
                if(rule_result = 'warning', [count], CAST([], 'Array(UInt32)'))
            ),
            'Map(LowCardinality(String), UInt32)'
        ) AS warning_rules,

        CAST(
            sumMap(
                if(rule_result = 'passed', [rule_id], CAST([], 'Array(LowCardinality(String))')),
                if(rule_result = 'passed', [count], CAST([], 'Array(UInt32)'))
            ),
            'Map(LowCardinality(String), UInt32)'
        ) AS passed_rules
    -- FINAL: until a merge, a deleted row still has its old version with is_deleted = 0
    FROM accessibility.evaluations_temp FINAL
    WHERE is_deleted = 0 AND is_migrated = 0
    GROUP BY
        context,
        website_id,
        page_id,
        evaluation_id,
        evaluation_date,
        score
)
SELECT *
FROM per_evaluation
ORDER BY evaluation_date DESC, evaluation_id DESC
LIMIT 1 BY context, website_id, page_id;

CREATE OR REPLACE VIEW v_latest_pages_evaluations_observatory AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'ams'
      AND website_id IN (SELECT website_id FROM institution_websites_dict
        WHERE is_in_observatory = true
          AND arrayExists(
                x -> dictGetOrDefault('directories_metadata_dict', 'is_in_observatory', x, false) = true,
                directories_ids
              ))
      AND dictGetOrDefault('pages_context_dict', 'is_in_observatory', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations FINAL
WHERE context = 'ams'
      AND website_id IN (SELECT website_id FROM institution_websites_dict
        WHERE is_in_observatory = true
          AND arrayExists(
                x -> dictGetOrDefault('directories_metadata_dict', 'is_in_observatory', x, false) = true,
                directories_ids
              ))
      AND dictGetOrDefault('pages_context_dict', 'is_in_observatory', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
      AND page_id NOT IN (SELECT page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'ams');

-- Same rows as v_latest_pages_evaluations_observatory, to look up one website or page.
-- Always filter by website_id or page_id: without a filter the base view is faster.
CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_observatory_lookup AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'ams'
      AND website_id IN (SELECT website_id FROM institution_websites_dict
        WHERE is_in_observatory = true
          AND arrayExists(
                x -> dictGetOrDefault('directories_metadata_dict', 'is_in_observatory', x, false) = true,
                directories_ids
              ))
      AND dictGetOrDefault('pages_context_dict', 'is_in_observatory', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT m.website_id, m.page_id, m.evaluation_id, m.evaluation_date, m.score, m.aaa_error_count, m.aa_error_count, m.a_error_count, m.total_error_count, m.failed_rules, m.warning_rules, m.passed_rules
FROM (
    SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
    FROM accessibility.latest_page_evaluations FINAL
    WHERE context = 'ams'
      AND website_id IN (SELECT website_id FROM institution_websites_dict
        WHERE is_in_observatory = true
          AND arrayExists(
                x -> dictGetOrDefault('directories_metadata_dict', 'is_in_observatory', x, false) = true,
                directories_ids
              ))
      AND dictGetOrDefault('pages_context_dict', 'is_in_observatory', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
) AS m
LEFT ANTI JOIN (
    SELECT website_id, page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'ams'
) AS t ON m.website_id = t.website_id AND m.page_id = t.page_id;

CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_ams AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'ams'
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations FINAL
WHERE context = 'ams'
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
      AND page_id NOT IN (SELECT page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'ams');

-- Same rows as v_latest_pages_evaluations_ams, to look up one website or page.
-- Always filter by website_id or page_id: without a filter the base view is faster.
CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_ams_lookup AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'ams'
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT m.website_id, m.page_id, m.evaluation_id, m.evaluation_date, m.score, m.aaa_error_count, m.aa_error_count, m.a_error_count, m.total_error_count, m.failed_rules, m.warning_rules, m.passed_rules
FROM (
    SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
    FROM accessibility.latest_page_evaluations FINAL
    WHERE context = 'ams'
      AND dictGetOrDefault('pages_context_dict', 'is_in_ams', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
) AS m
LEFT ANTI JOIN (
    SELECT website_id, page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'ams'
) AS t ON m.website_id = t.website_id AND m.page_id = t.page_id;


-- Global statistics
DROP VIEW IF EXISTS mv_global_statistics;
DROP TABLE IF EXISTS global_statistics;
CREATE TABLE global_statistics (
    min_score Float32,
    max_score Float32,
    avg_score Decimal32(2),
    directories_count UInt32,
    institutions_count UInt32,
    websites_count UInt32,
    evaluations_count UInt32,
    count_pages UInt32,
    oldest_evaluation_date DateTime,
    recent_evaluation_date DateTime,
    pagesWithoutAAAErrors_count UInt32,
    pagesWithoutAAErrors_count UInt32,
    pagesWithoutAErrors_count UInt32,
    total_errors_sum UInt64,
    top_websites Array(Tuple(index UInt64, id UInt64, directoryId UInt64, entity String, name String, score Float64))
) ENGINE = MergeTree
ORDER BY tuple();

DROP VIEW IF EXISTS mv_global_statistics;
CREATE MATERIALIZED VIEW mv_global_statistics
REFRESH EVERY 2 MINUTE
TO global_statistics
AS
SELECT
    min(score)                                         AS min_score,
    max(score)                                         AS max_score,
    if(isNaN(avg(CAST(score, 'Decimal64(4)'))), 0, avg(CAST(score, 'Decimal64(4)')))              AS avg_score,
    dictGet('dict_app_counters', 'total_count', tuple('directories_obs'))        AS directories_count,
    dictGet('dict_app_counters', 'total_count', tuple('institutions'))           AS institutions_count,
    dictGet('dict_app_counters', 'total_count', tuple('websites_observatorio'))  AS websites_count,
    uniq(evaluation_id)                                                          AS evaluations_count,
    dictGet('dict_app_counters', 'total_count', tuple('pages_observatorio'))     AS count_pages,
    min(evaluation_date)                               AS oldest_evaluation_date,
    max(evaluation_date)                               AS recent_evaluation_date,
    countIf(aaa_error_count = 0)                       AS pagesWithoutAAAErrors_count,
    countIf(aa_error_count = 0)                        AS pagesWithoutAAErrors_count,
    countIf(a_error_count = 0)                         AS pagesWithoutAErrors_count,
    sum(total_error_count)                             AS total_errors_sum,
    (
    SELECT
        groupArray(
            CAST(
                tuple(
                    toUInt64(ifNull(index, 0)),
                    toUInt64(ifNull(id, 0)),
                    toUInt64(ifNull(directoryId, 0)),
                    toString(ifNull(entity, '')),
                    toString(ifNull(name, '')),
                    toFloat64(ifNull(score, 0))
                ),
                'Tuple(index UInt64, id UInt64, directoryId UInt64, entity String, name String, score Float64)'
            )
        ) AS topWebsites
    FROM (
        SELECT
            ROW_NUMBER() OVER (
                ORDER BY
                    avg_score DESC,
                    page_count DESC,
                    pagesWithoutErrorsAAA DESC,
                    pagesWithoutErrorsAA DESC,
                    pagesWithoutErrorsA DESC
            ) AS index,
            website_id AS id,
            toUInt64(if(empty(meta.3), 0, ifNull(meta.3[1], 0))) AS directoryId,
            ifNull(meta.1, '') AS entity,
            ifNull(meta.2, '') AS name,
            avg_score AS score
        FROM (
            SELECT
                toUInt64(ifNull(website_id, 0)) AS website_id,
                toFloat64(ifNull(avg(score), 0)) AS avg_score,
                countIf(ifNull(a_error_count, 0) = 0 AND ifNull(aa_error_count, 0) > 0) AS pagesWithoutErrorsA,
                countIf(ifNull(a_error_count, 0) = 0 AND ifNull(aa_error_count, 0) = 0 AND ifNull(aaa_error_count, 0) > 0) AS pagesWithoutErrorsAA,
                countIf(ifNull(a_error_count, 0) = 0 AND ifNull(aa_error_count, 0) = 0 AND ifNull(aaa_error_count, 0) = 0) AS pagesWithoutErrorsAAA,
                dictGetOrDefault(
                    'institution_websites_dict',
                    ('institution_name', 'website_title', 'directories_ids'),
                    toUInt64(ifNull(website_id, 0)),
                    (CAST('' AS String), CAST('' AS String), CAST([] AS Array(UInt64)))
                ) AS meta,
                dictGetUInt32OrDefault(
                    'institution_websites_dict',
                    'page_count',
                    toUInt64(ifNull(website_id, 0)),
                    toUInt32(0)
                ) AS page_count
            FROM accessibility.v_latest_pages_evaluations_observatory
            WHERE website_id IS NOT NULL
            GROUP BY website_id
            ORDER BY
                avg_score DESC,
                page_count DESC,
                pagesWithoutErrorsAAA DESC,
                pagesWithoutErrorsAA DESC,
                pagesWithoutErrorsA DESC
            LIMIT 3
        )
        ORDER BY index ASC
    )
    ) AS top_websites
FROM accessibility.v_latest_pages_evaluations_observatory;


CREATE OR REPLACE VIEW v_global_stats AS
SELECT
    avg_score AS score,
    websites_count AS websitesCount,
    directories_count AS directoriesCount,
    institutions_count AS entitiesCount,
    count_pages AS pagesCount,
    recent_evaluation_date AS recentPageDate,
    oldest_evaluation_date AS oldestPageDate
FROM global_statistics;

-- Global rules top summary
DROP VIEW IF EXISTS global_rules_top_summary_mv;
DROP TABLE IF EXISTS global_rules_top_summary;
CREATE TABLE global_rules_top_summary
(
    rule_id          LowCardinality(String),
    rule_result      LowCardinality(String),
    occurrence_count UInt64,
    pages_count      UInt64,
    websites_count   UInt64
)
ENGINE = MergeTree
ORDER BY (rule_result, rule_id);

DROP VIEW IF EXISTS global_rules_top_summary_mv;
CREATE MATERIALIZED VIEW global_rules_top_summary_mv
REFRESH EVERY 5 MINUTE
TO global_rules_top_summary
AS
WITH latest_pages AS (
    SELECT 
        website_id, 
        page_id, 
        failed_rules, 
        warning_rules, 
        passed_rules
    FROM accessibility.v_latest_pages_evaluations_observatory
)
SELECT
    CAST(rule_id, 'LowCardinality(String)') AS rule_id,
    CAST(rule_result, 'LowCardinality(String)') AS rule_result,
    sum(toUInt64(count)) AS occurrence_count,
    uniqExact(website_id, page_id) AS pages_count,
    uniqExact(website_id) AS websites_count
FROM (
    SELECT website_id, page_id, rule_id, count, 'failed' AS rule_result
    FROM latest_pages
    ARRAY JOIN mapKeys(failed_rules) AS rule_id, mapValues(failed_rules) AS count

    UNION ALL

    SELECT website_id, page_id, rule_id, count, 'warning' AS rule_result
    FROM latest_pages
    ARRAY JOIN mapKeys(warning_rules) AS rule_id, mapValues(warning_rules) AS count

    UNION ALL

    SELECT website_id, page_id, rule_id, count, 'passed' AS rule_result
    FROM latest_pages
    ARRAY JOIN mapKeys(passed_rules) AS rule_id, mapValues(passed_rules) AS count
)
GROUP BY rule_id, rule_result;



CREATE OR REPLACE VIEW v_rules_global_top_summary AS
SELECT
    groupArrayIf(
        CAST(
            tuple(rule_id, occurrence_count, pages_count, websites_count),
            'Tuple(key String, occurrenceCount UInt64, pagesCount UInt64, websitesCount UInt64)'
        ),
        rule_result = 'failed'
    ) AS topErrors,

    groupArrayIf(
        CAST(
            tuple(rule_id, occurrence_count, pages_count, websites_count),
            'Tuple(key String, occurrenceCount UInt64, pagesCount UInt64, websitesCount UInt64)'
        ),
        rule_result = 'passed'
    ) AS topBestPractices
FROM
(
    SELECT
        rule_id,
        rule_result,
        occurrence_count,
        pages_count,
        websites_count
    FROM accessibility.global_rules_top_summary
    WHERE rule_result IN ('failed', 'passed')
      AND occurrence_count > 0
    ORDER BY occurrence_count DESC
    LIMIT 5 BY rule_result
);

CREATE OR REPLACE VIEW v_conformance_global_summary AS
SELECT
    map(
        'declarations', map(
            'total', map(
                'websites', map(
                    'conform', countIf(dec_status = 'CONFORM'),
                    'partial', countIf(dec_status = 'PARTIALLY_CONFORM'),
                    'not_conform', countIf(dec_status = 'NON_CONFORM')
                ),
                'apps', map('conform', 0, 'partial', 0, 'not_conform', 0)
            ),
            'currentYear', map(
                'websites', map(
                    'conform', countIf(dec_status = 'CONFORM' AND is_current_year),
                    'partial', countIf(dec_status = 'PARTIALLY_CONFORM' AND is_current_year),
                    'not_conform', countIf(dec_status = 'NON_CONFORM' AND is_current_year)
                ),
                'apps', map('conform', 0, 'partial', 0, 'not_conform', 0)
            )
        ),
        'badges', map(
            'total', map(
                'websites', map(
                    'gold', countIf(stamp_status = 'GOLD'),
                    'silver', countIf(stamp_status = 'SILVER'),
                    'bronze', countIf(stamp_status = 'BRONZE')
                ),
                'apps', map('gold', 0, 'silver', 0, 'bronze', 0)
            ),
            'currentYear', map(
                'websites', map(
                    'gold', countIf(stamp_status = 'GOLD' AND is_current_year),
                    'silver', countIf(stamp_status = 'SILVER' AND is_current_year),
                    'bronze', countIf(stamp_status = 'BRONZE' AND is_current_year)
                ),
                'apps', map('gold', 0, 'silver', 0, 'bronze', 0)
            )
        )
    ) AS conformanceSummary
FROM
(
    SELECT
        m.website_id,
        dictGetOrDefault('declarations_dict', 'status', m.website_id, '') AS dec_status,
        dictGetOrDefault('stamps_dict', 'stamp', m.website_id, '') AS stamp_status,
        true AS is_current_year
    FROM institution_websites_dict AS m
    WHERE m.is_in_observatory = true
);



-- Directories: global statistics
DROP VIEW IF EXISTS mv_global_directories_statistics;
DROP TABLE IF EXISTS global_directories_statistics;
CREATE TABLE global_directories_statistics (
    min_score Float32,
    max_score Float32,
    avg_score Decimal32(2),
    directories_count UInt32,
    institutions_count UInt32,
    websites_count UInt32,
    page_count UInt32,
    oldest_evaluation_date DateTime,
    recent_evaluation_date DateTime
) ENGINE = MergeTree
ORDER BY tuple();

DROP VIEW IF EXISTS mv_global_directories_statistics;
CREATE MATERIALIZED VIEW mv_global_directories_statistics
REFRESH EVERY 2 MINUTE
TO global_directories_statistics
AS
SELECT
    min(score)                       AS min_score,
    max(score)                       AS max_score,
    if(isNaN(avg(CAST(score, 'Decimal64(4)'))), 0, avg(CAST(score, 'Decimal64(4)'))) AS avg_score,
    dictGet('dict_app_counters', 'total_count', tuple('directories_obs'))        AS directories_count,
    dictGet('dict_app_counters', 'total_count', tuple('institutions'))           AS institutions_count,
    dictGet('dict_app_counters', 'total_count', tuple('websites_observatorio'))  AS websites_count,
    dictGet('dict_app_counters', 'total_count', tuple('pages_observatorio'))     AS page_count,
    min(evaluation_date)             AS oldest_evaluation_date,
    max(evaluation_date)             AS recent_evaluation_date
FROM accessibility.v_latest_pages_evaluations_observatory
WHERE notEmpty(dictGetOrDefault('institution_websites_dict', 'directories_ids', website_id, []));
 
 

-- Ranked directories
DROP VIEW IF EXISTS mv_ranked_directories;
DROP TABLE IF EXISTS ranked_directories;
CREATE TABLE ranked_directories (
    directory_id UInt32,
    name LowCardinality(String),
    score_avg Float32,
    institutions_count UInt32,
    websites_count UInt32,
    page_count UInt32,
    stamps_count UInt32,
    declarations_count UInt32,
    oldest_evaluation_date DateTime,
    recent_evaluation_date DateTime,
    a_conform_count UInt32,
    aa_conform_count UInt32,
    aaa_conform_count UInt32,
    total_bronze_stamps UInt32,
    total_silver_stamps UInt32,
    total_gold_stamps UInt32,
    total_nonconform_declarations UInt32,
    total_partiallyconform_declarations UInt32,
    total_conform_declarations UInt32
) ENGINE = MergeTree
ORDER BY (directory_id)
SETTINGS index_granularity = 4096;

DROP  VIEW IF EXISTS mv_ranked_directories;
CREATE MATERIALIZED VIEW mv_ranked_directories
REFRESH EVERY 2 MINUTE
TO ranked_directories
AS
WITH
    website_stats AS (
        SELECT
            website_id,
            sum(score)                    AS score_sum,
            count()                       AS page_count,
            min(evaluation_date)          AS oldest_evaluation_date,
            max(evaluation_date)          AS recent_evaluation_date,
            countIf(a_error_count   > 0)  AS pages_with_a_errors,
            countIf(aa_error_count  > 0)  AS pages_with_aa_errors,
            countIf(aaa_error_count > 0)  AS pages_with_aaa_errors
        FROM accessibility.v_latest_pages_evaluations_observatory
        GROUP BY website_id
    ),

    directory_websites AS (
        SELECT id AS directory_id, arrayJoin(website_ids) AS website_id
        FROM directories_metadata_dict
        WHERE is_in_observatory = true
    ),

    directory_metrics AS (
        SELECT
            dw.directory_id AS directory_id,
            dictGetOrDefault('directories_metadata_dict',
                ('name', 'website_count', 'total_stamps', 'total_declarations',
                 'total_bronze_stamps', 'total_silver_stamps', 'total_gold_stamps',
                 'total_nonconform_declarations', 'total_partiallyconform_declarations',
                 'total_conform_declarations'),
                dw.directory_id, ('', 0, 0, 0, 0, 0, 0, 0, 0, 0)) AS meta,
            sum(ws.score_sum) / sum(ws.page_count)                AS score_avg,
            uniqExact(dictGetOrDefault('institution_websites_dict', 'institution_id',
                                       toUInt64(dw.website_id), 0)) AS institutions_count,
            sum(ws.page_count)                                    AS page_count,
            min(ws.oldest_evaluation_date)                        AS oldest_evaluation_date,
            max(ws.recent_evaluation_date)                        AS recent_evaluation_date,
            countIf(ws.pages_with_a_errors = 0 AND ws.pages_with_aa_errors > 0)   AS a_conform_count,
            countIf(ws.pages_with_a_errors = 0 AND ws.pages_with_aa_errors = 0
                    AND ws.pages_with_aaa_errors > 0)                             AS aa_conform_count,
            countIf(ws.pages_with_a_errors = 0 AND ws.pages_with_aa_errors = 0
                    AND ws.pages_with_aaa_errors = 0)                             AS aaa_conform_count
        FROM directory_websites AS dw
        INNER JOIN website_stats AS ws ON ws.website_id = dw.website_id
        GROUP BY dw.directory_id
    )
SELECT
    directory_id,
    meta.1  AS name,
    score_avg,
    institutions_count,
    meta.2  AS websites_count,
    page_count,
    meta.3  AS stamps_count,
    meta.4  AS declarations_count,
    oldest_evaluation_date,
    recent_evaluation_date,
    a_conform_count,
    aa_conform_count,
    aaa_conform_count,
    meta.5  AS total_bronze_stamps,
    meta.6  AS total_silver_stamps,
    meta.7  AS total_gold_stamps,
    meta.8  AS total_nonconform_declarations,
    meta.9  AS total_partiallyconform_declarations,
    meta.10 AS total_conform_declarations
FROM directory_metrics;

CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_monitor AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'monitor'
      AND dictGetOrDefault('pages_context_dict', 'is_in_mymonitor', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations FINAL
WHERE context = 'monitor'
      AND dictGetOrDefault('pages_context_dict', 'is_in_mymonitor', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
      AND page_id NOT IN (SELECT page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'monitor');

-- Same rows as v_latest_pages_evaluations_monitor, to look up one website or page.
-- Always filter by website_id or page_id: without a filter the base view is faster.
CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_monitor_lookup AS
SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
FROM accessibility.latest_page_evaluations_temp
WHERE context = 'monitor'
      AND dictGetOrDefault('pages_context_dict', 'is_in_mymonitor', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
UNION ALL
SELECT m.website_id, m.page_id, m.evaluation_id, m.evaluation_date, m.score, m.aaa_error_count, m.aa_error_count, m.a_error_count, m.total_error_count, m.failed_rules, m.warning_rules, m.passed_rules
FROM (
    SELECT website_id, page_id, evaluation_id, evaluation_date, score,
    aaa_error_count, aa_error_count, a_error_count, total_error_count,
    failed_rules, warning_rules, passed_rules
    FROM accessibility.latest_page_evaluations FINAL
    WHERE context = 'monitor'
      AND dictGetOrDefault('pages_context_dict', 'is_in_mymonitor', page_id, false) = true
      AND dictGetOrDefault('pages_context_dict', 'is_archived', page_id, false) = false
      AND dictGetOrDefault('pages_context_dict', 'is_deleted', page_id, false) = false
      AND is_deleted = 0
) AS m
LEFT ANTI JOIN (
    SELECT website_id, page_id FROM accessibility.latest_page_evaluations_temp WHERE context = 'monitor'
) AS t ON m.website_id = t.website_id AND m.page_id = t.page_id;
