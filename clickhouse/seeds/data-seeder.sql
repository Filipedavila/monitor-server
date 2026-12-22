INSERT INTO evaluations (
    context,
    evaluation_id,
    directories_ids,
    institution_id,
    website_id,
    page_id,
    evaluation_date,
    score,
    rule_id,
    count,
    rule_result,
    ruleset_version
)
WITH 
    (
         SELECT groupArray(tuple(rule_id, expected_result)) 
        FROM rules_dict
    ) AS global_rules
SELECT
    'ams' AS context,
    number + 100000000 AS evaluation_id,
    directories_ids,
    institution_id,
    website_id,
    page_id,
    evaluation_date,
    score,
    rule_tuple.1 AS rule_id,
    toUInt32((rand() % 200) + 1) AS count,
    rule_tuple.2 AS rule_result,
    '2.0.0' AS ruleset_version
FROM (
    SELECT
        number,
        arraySlice(
            arrayShuffle(arrayMap(x -> x + 1, range(44))),
            1,
            CASE 
                WHEN rand() % 100 < 70 THEN 1 
                WHEN rand() % 100 < 90 THEN 2 
                ELSE 3 
            END
        ) AS directories_ids,
        (rand() % 40) + 1 AS institution_id,
        (rand() % 2000) + 1 AS website_id,
        (rand() % 30000) + 1 AS page_id,
        subtractDays(now(), (rand() % 1826) + 1) AS evaluation_date,
        (rand() % 1001) / 100 AS score,
        arraySlice(arrayShuffle(global_rules), 1, 25) AS selected_rules
    FROM numbers(2000000)
)
ARRAY JOIN selected_rules AS rule_tuple;


INSERT INTO evaluations_temp (
    context,
    evaluation_id,
    directories_ids,
    institution_id,
    website_id,
    page_id,
    evaluation_date,
    score,
    rule_id,
    count,
    rule_result,
    ruleset_version
)
WITH 
    (
         SELECT groupArray(tuple(rule_id, expected_result)) 
        FROM rules_dict
    ) AS global_rules
SELECT
    'ams' AS context,
    number + 1000000 AS evaluation_id,
    directories_ids,
    institution_id,
    website_id,
    page_id,
    evaluation_date,
    score,
    rule_tuple.1 AS rule_id,
    toUInt32((rand() % 200) + 1) AS count,
    rule_tuple.2 AS rule_result,
    '2.0.0' AS ruleset_version
FROM (
    SELECT
        number,
        arraySlice(
            arrayShuffle(arrayMap(x -> x + 1, range(44))),
            1,
            CASE 
                WHEN rand() % 100 < 70 THEN 1 
                WHEN rand() % 100 < 90 THEN 2 
                ELSE 3 
            END
        ) AS directories_ids,
        (rand() % 40) + 1 AS institution_id,
        (rand() % 2000) + 1 AS website_id,
        (rand() % 30000) + 1 AS page_id,
        subtractDays(now(), (rand() % 1826) + 1) AS evaluation_date,
        (rand() % 1001) / 100 AS score,
        arraySlice(arrayShuffle(global_rules), 1, 25) AS selected_rules
    FROM numbers(200000)
)
ARRAY JOIN selected_rules AS rule_tuple;