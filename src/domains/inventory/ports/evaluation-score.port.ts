/**
 * SQL of the latest evaluation of a page, implemented by the audit engine.
 * The arguments are interpolated: pass column names and bound parameters, never user input.
 */
export interface EvaluationScoreSql {
  /** Columns: `id`, `score`, `created_at`, `"A"`, `"AA"`, `"AAA"`, `tag_count`. */
  latestEvaluationOfPage(pageIdColumn: string, contextIds: string): string;

  /** Columns: `page_id`, `score`, `"A"`, `"AA"`, `"AAA"`. */
  latestEvaluationPerPage(contextIds: string): string;
}

export const EvaluationScoreSql = Symbol('EvaluationScoreSql');
