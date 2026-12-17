// The arguments are interpolated: pass column names and bound parameters, never user input.

export const latestEvaluationOfPageSql = (pageIdColumn: string, contextIds: string): string => `(
      SELECT e.id, e.score, e.created_at, e."A", e."AA", e."AAA", e.tag_count
      FROM evaluations e
      WHERE e.page_id = ${pageIdColumn}
        AND EXISTS (
          SELECT 1 FROM evaluation_contexts ec
          WHERE ec.evaluation_id = e.id AND ec.context_id IN (${contextIds})
        )
      ORDER BY e.created_at DESC
      LIMIT 1
    )`;

export const latestEvaluationPerPageSql = (contextIds: string): string => `(
    SELECT DISTINCT ON (e.page_id) e.page_id, e.score, e."A", e."AA", e."AAA"
    FROM evaluations e
    WHERE EXISTS (
      SELECT 1 FROM evaluation_contexts ec
      WHERE ec.evaluation_id = e.id AND ec.context_id IN (${contextIds})
    )
    ORDER BY e.page_id, e.created_at DESC
  )`;
