import { EvaluationScoreSql } from '../ports/evaluation-score.port';

/** From the latest evaluation of each active page, in one context. NULL when there is none. */
export interface WebsiteEvaluationSummary {
  avgScore: number | null;
  A: number | null;
  AA: number | null;
  AAA: number | null;
}

/**
 * Scalar subquery, as JSON. Needs the parameter `scoreContextId`.
 * `idColumn` is interpolated: never pass user input.
 */
export const websiteSummarySql = (scoreSql: EvaluationScoreSql, idColumn: string): string => `(
      SELECT json_build_object(
        'avgScore', ROUND(AVG(le.score), 1),
        'A', SUM(le."A"),
        'AA', SUM(le."AA"),
        'AAA', SUM(le."AAA")
      )
      FROM pages pg
      INNER JOIN page_contexts pc
        ON pc.page_id = pg.id AND pc.context_id = :scoreContextId
      INNER JOIN LATERAL ${scoreSql.latestEvaluationOfPage('pg.id', ':scoreContextId')} le ON TRUE
      WHERE pg.website_id = ${idColumn}
        AND pg.deleted_at IS NULL
        AND pg.archived_at IS NULL
    )`;

/** The same as `websiteSummarySql`, for every website in a single pass. */
export const websiteScoresSql = (scoreSql: EvaluationScoreSql): string => `
  SELECT
    pg.website_id,
    ROUND(AVG(l.score), 1) AS score,
    SUM(l."A") AS "A",
    SUM(l."AA") AS "AA",
    SUM(l."AAA") AS "AAA"
  FROM pages pg
  INNER JOIN page_contexts pc
    ON pc.page_id = pg.id AND pc.context_id = :scoreContextId
  INNER JOIN ${scoreSql.latestEvaluationPerPage(':scoreContextId')} l ON l.page_id = pg.id
  WHERE pg.deleted_at IS NULL AND pg.archived_at IS NULL
  GROUP BY pg.website_id`;

export const joinedWebsiteSummarySql = (alias: string): string => `json_build_object(
      'avgScore', ${alias}.score,
      'A', ${alias}."A",
      'AA', ${alias}."AA",
      'AAA', ${alias}."AAA"
    )`;
