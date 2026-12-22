-- Rebuilds latest_page_evaluations from evaluations, with the same query as
-- mv_latest_page_evaluations. The other aggregates are refreshable views:
-- refresh.sql recalculates them.
TRUNCATE TABLE accessibility.latest_page_evaluations;

INSERT INTO accessibility.latest_page_evaluations
SELECT
    context,
    website_id,
    argMax(page_id, evaluation_date) AS page_id,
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
