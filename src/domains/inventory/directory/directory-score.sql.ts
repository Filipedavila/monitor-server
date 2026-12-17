import { EvaluationScoreSql } from '../ports/evaluation-score.port';
import { websiteScoresSql } from '../website/website-score.sql';

/**
 * The score of every directory, in a single query: the average of the scores of its websites.
 * Websites without a score are left out; a directory with none has no row.
 *
 * The websites of a directory come from the view `v_directory_website` (UNION or
 * INTERSECTION of its tags, removed websites left out).
 *
 * Needs the parameter `scoreContextId`.
 */
export const directoryScoresSql = (scoreSql: EvaluationScoreSql): string => `
  WITH website_scores AS (${websiteScoresSql(scoreSql)}),
  directory_websites AS (
    SELECT dw.directory_id, dw.website_id, s.score
    FROM v_directory_website dw
    INNER JOIN website_scores s ON s.website_id = dw.website_id
  )
  SELECT directory_id, ROUND(AVG(score), 1) AS score
  FROM directory_websites
  GROUP BY directory_id`;
