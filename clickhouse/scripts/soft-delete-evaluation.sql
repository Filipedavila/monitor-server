-- Marks an evaluation of the current period as removed, in one context.
-- The column is qualified because the SELECT also names a value is_deleted.
-- Parameters: {context:String} ('ams' or 'monitor'), {evaluationId:UInt32}.
INSERT INTO accessibility.evaluations_temp (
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
    ruleset_version,
    is_deleted
)
SELECT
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
    ruleset_version,
    1 AS is_deleted
FROM accessibility.evaluations_temp FINAL
WHERE context = {context:String}
  AND evaluation_id = {evaluationId:UInt32}
  AND evaluations_temp.is_deleted = 0
  AND is_migrated = 0;
