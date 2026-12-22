export interface EvaluationFilterOptions {
  websiteId?: number;
  pageId?: number;
  directoryId?: number;
  /**
   * true  -> accessibility.v_latest_pages_evaluations_observatory (Observatory pages only)
   * false -> accessibility.v_latest_pages_evaluations_ams (every AMS page)
   */
  onlyObservatory?: boolean;
  institutionId?: number;
  tagId?: number;
  context?: 'ams' | 'monitor';
}

export interface ClickHouseQueryParams {
  [key: string]: string | number | boolean | Array<string | number>;
}

export interface BuiltQuery {
  query: string;
  queryParams: ClickHouseQueryParams;
}

export type CounterType = 'directory' | 'institution' | 'website' | 'page';

const VIEW_OBSERVATORY = 'accessibility.v_latest_pages_evaluations_observatory';
const VIEW_AMS = 'accessibility.v_latest_pages_evaluations_ams';
const VIEW_MONITOR = 'accessibility.v_latest_pages_evaluations_monitor';
const VIEW_OBSERVATORY_LOOKUP = 'accessibility.v_latest_pages_evaluations_observatory_lookup';
const VIEW_AMS_LOOKUP = 'accessibility.v_latest_pages_evaluations_ams_lookup';
const VIEW_MONITOR_LOOKUP = 'accessibility.v_latest_pages_evaluations_monitor_lookup';

const QUARTILE_TYPE =
  'Tuple(total String, percentage String, interval Tuple(lower String, upper String))';
const ROW_ITEM_TYPE = `Tuple(key String, occurrenceCount String, pageCount String, level String, quartiles Array(${QUARTILE_TYPE}))`;
const TABLE_TYPE = `Tuple(keys Array(String), data Array(${ROW_ITEM_TYPE}))`;
const TOP_RULE_TYPE =
  'Tuple(key String, occurrenceCount UInt64, pagesCount UInt64, websitesCount UInt64)';

/**
 * Builds the `combined_latest` CTE from the Observatory or the AMS view.
 * Deduplication is in the views: only the filters are applied here.
 */
export const buildEvaluationsCombinedLatestCTE = (
  options: EvaluationFilterOptions = {},
): { cteSql: string; queryParams: ClickHouseQueryParams } => {
  if (options.context === 'monitor' && options.websiteId === undefined) {
    throw new Error('The Monitor metrics need a website');
  }
  if (
    options.context === 'monitor' &&
    (options.directoryId !== undefined ||
      options.institutionId !== undefined ||
      options.tagId !== undefined ||
      options.pageId !== undefined)
  ) {
    throw new Error('The Monitor metrics only exist for a website');
  }
  const conditions: string[] = ['1 = 1'];
  const queryParams: ClickHouseQueryParams = {};

  if (options.websiteId !== undefined) {
    conditions.push(`website_id = {websiteId: UInt32}`);
    queryParams.websiteId = options.websiteId;
  }

  if (options.pageId !== undefined) {
    conditions.push(`page_id = {pageId: UInt32}`);
    queryParams.pageId = options.pageId;
  }

  if (options.directoryId !== undefined) {
    // Fonte de verdade: directories_metadata_dict.website_ids
    conditions.push(
      `website_id IN (
            SELECT arrayJoin(
                dictGetOrDefault(
                    'directories_metadata_dict',
                    'website_ids',
                    toUInt64({directoryId: UInt32}),
                    CAST([], 'Array(UInt32)')
                )
            )
        )`,
    );
    if (options.onlyObservatory) {
      conditions.push(
        `dictGetOrDefault('directories_metadata_dict', 'is_in_observatory', toUInt64({directoryId: UInt32}), false) = true`,
      );
    }
    queryParams.directoryId = options.directoryId;
  }

  if (options.institutionId !== undefined) {
    // The view has no institution_id: it comes from the dictionary
    conditions.push(
      `dictGetOrDefault('institution_websites_dict', 'institution_id', website_id, 0) = {institutionId: UInt32}`,
    );
    queryParams.institutionId = options.institutionId;
  }

  if (options.tagId !== undefined) {
    conditions.push(
      `has(dictGetOrDefault('institution_websites_dict', 'tags_ids', website_id, CAST([], 'Array(Int32)')), {tagId: Int32})`,
    );
    queryParams.tagId = options.tagId;
  }

  const byWebsite = options.websiteId !== undefined;
  const source =
    options.context === 'monitor'
      ? byWebsite
        ? VIEW_MONITOR_LOOKUP
        : VIEW_MONITOR
      : options.onlyObservatory
        ? byWebsite
          ? VIEW_OBSERVATORY_LOOKUP
          : VIEW_OBSERVATORY
        : byWebsite
          ? VIEW_AMS_LOOKUP
          : VIEW_AMS;
  const whereClause = conditions.join('\n          AND ');

  const cteSql = `
    combined_latest AS (
        SELECT
            website_id,
            page_id,
            score,
            aaa_error_count,
            aa_error_count,
            a_error_count,
            total_error_count,
            failed_rules,
            warning_rules,
            passed_rules,
            evaluation_date
        FROM ${source}
        WHERE ${whereClause}
    )
  `;

  return { cteSql, queryParams };
};

const sumRules = (side: 'failed' | 'passed') => `
            sumMap(${side}_rules) AS ${side}_total,
            countMap(${side}_rules) AS ${side}_pages,
            uniqExactMap(mapApply((k, v) -> (k, website_id), ${side}_rules)) AS ${side}_websites,
            groupArrayMap(${side}_rules) AS ${side}_counts`;

const topRules = (side: 'failed' | 'passed') => `
        arraySlice(
            arrayReverseSort(arrayMap(k -> (c.${side}_total[k], k, c.${side}_pages[k], c.${side}_websites[k]), mapKeys(c.${side}_total))),
            1, 10
        ) AS ${side}_top,
        arrayMap(t -> (t, arraySort(c.${side}_counts[t.2])), ${side}_top) AS ${side}_top_counts,
        arrayMap(e -> (e, arrayReduce('quantilesExact(0.25, 0.50, 0.75, 1.0)', e.2)), ${side}_top_counts) AS ${side}_top_quartiles,
        arrayMap(
            e -> tuple(
                e.1.1.1,
                CAST(
                    (
                        e.1.1.2,
                        toString(e.1.1.1),
                        toString(e.1.1.3),
                        toString(dictGet('rules_dict', 'wcag_level', e.1.1.2)),
                        arrayMap(
                            b -> tuple(
                                toString(length(b)),
                                toString(round((length(b) / e.1.1.3) * 100)),
                                tuple(toString(b[1]), toString(b[-1]))
                            ),
                            arrayFilter(
                                b -> length(b) > 0,
                                [
                                    arrayFilter(v -> v <= e.2[1], e.1.2),
                                    arrayFilter(v -> v > e.2[1] AND v <= e.2[2], e.1.2),
                                    arrayFilter(v -> v > e.2[2] AND v <= e.2[3], e.1.2),
                                    arrayFilter(v -> v > e.2[3], e.1.2)
                                ]
                            )
                        )
                    ),
                    '${ROW_ITEM_TYPE}'
                )
            ),
            ${side}_top_quartiles
        ) AS ${side}_row_items,
        arrayMap(t -> t.2, arrayReverseSort(${side}_row_items)) AS ${side}_rows`;

/** The view is read once, in `totals`: reading `combined_latest` in several CTEs ran it that many times. */
export const buildGlobalAnalyticsQuery = (options: EvaluationFilterOptions = {}): BuiltQuery => {
  const { cteSql, queryParams } = buildEvaluationsCombinedLatestCTE(options);

  const isMonitor = options.context === 'monitor';
  const counterRegistry: Record<CounterType, string> = isMonitor
    ? {
        directory: 'toUInt64(0)',
        institution: 'toUInt64(0)',
        website: 'toUInt64(0)',
        page: 'toUInt64(0)',
      }
    : {
        directory: options.onlyObservatory
          ? `dictGet('dict_app_counters', 'total_count', tuple('directories_obs'))`
          : `dictGet('dict_app_counters', 'total_count', tuple('directories'))`,
        institution: `dictGet('dict_app_counters', 'total_count', tuple('institutions'))`,
        website: options.onlyObservatory
          ? `dictGet('dict_app_counters', 'total_count', tuple('websites_observatorio'))`
          : `dictGet('dict_app_counters', 'total_count', tuple('websites'))`,
        page: options.onlyObservatory
          ? `dictGet('dict_app_counters', 'total_count', tuple('pages_observatorio'))`
          : `dictGet('dict_app_counters', 'total_count', tuple('pages'))`,
      };

  // The dictionary counters are global: with a scope filter the values of combined_latest are used
  const hasScopeFilter =
    options.websiteId !== undefined ||
    options.pageId !== undefined ||
    options.directoryId !== undefined ||
    options.institutionId !== undefined ||
    options.tagId !== undefined;

  const websitesExpr = hasScopeFilter ? 'c.websitesCount' : counterRegistry.website;
  const pagesExpr = hasScopeFilter ? 'c.total_pages_evaluated' : counterRegistry.page;

  const query = `
WITH
    ${cteSql},

    totals AS (
        SELECT
            count() AS total_pages_evaluated,
            round(avg(score), 2) AS global_avg_score,
            sum(total_error_count) AS total_errors_across_all_pages,
            min(evaluation_date) AS oldestPageDate,
            max(evaluation_date) AS recentPageDate,
            uniqExact(website_id) AS websitesCount,
            countIf(a_error_count = 0 AND aa_error_count > 0) AS pagesWithoutErrorsA,
            countIf(a_error_count = 0 AND aa_error_count = 0 AND aaa_error_count > 0) AS pagesWithoutErrorsAA,
            countIf(a_error_count = 0 AND aa_error_count = 0 AND aaa_error_count = 0) AS pagesWithoutErrorsAAA,
            [
                countIf(floor(score) = 0),
                countIf(floor(score) = 1),
                countIf(floor(score) = 2),
                countIf(floor(score) = 3),
                countIf(floor(score) = 4),
                countIf(floor(score) = 5),
                countIf(floor(score) = 6),
                countIf(floor(score) = 7),
                countIf(floor(score) = 8),
                countIf(floor(score) >= 9)
            ] AS scoreDistributionFrequency,
            ${sumRules('failed')},
            ${sumRules('passed')}
        FROM combined_latest
    ),

    app_counters AS (
        SELECT
            ${counterRegistry.directory} AS directoriesCount,
            ${counterRegistry.institution} AS entitiesCount
    )

SELECT
    score,
    recentPageDate,
    oldestPageDate,
    directoriesCount,
    entitiesCount,
    websitesCount,
    pagesCount,
    avgPagesPerWebsite,
    total_pages_evaluated,
    global_avg_score,
    total_errors_across_all_pages,
    pagesWithoutErrorsA,
    pagesWithoutErrorsAA,
    pagesWithoutErrorsAAA,
    scoreDistributionFrequency,
    topErrors,
    topBestPractices,
    successDetailsTable,
    errorsDetailsTable
FROM (
    SELECT
        c.global_avg_score AS score,
        c.recentPageDate AS recentPageDate,
        c.oldestPageDate AS oldestPageDate,
        ac.directoriesCount AS directoriesCount,
        ac.entitiesCount AS entitiesCount,
        ${websitesExpr} AS websitesCount,
        ${pagesExpr} AS pagesCount,
        if(${websitesExpr} > 0, ${pagesExpr} / ${websitesExpr}, 0) AS avgPagesPerWebsite,

        c.total_pages_evaluated AS total_pages_evaluated,
        c.global_avg_score AS global_avg_score,
        c.total_errors_across_all_pages AS total_errors_across_all_pages,
        c.pagesWithoutErrorsA AS pagesWithoutErrorsA,
        c.pagesWithoutErrorsAA AS pagesWithoutErrorsAA,
        c.pagesWithoutErrorsAAA AS pagesWithoutErrorsAAA,

        c.scoreDistributionFrequency AS scoreDistributionFrequency,

        CAST(arrayMap(t -> (t.2, t.1, t.3, t.4), arrayReverseSort(failed_top)), 'Array(${TOP_RULE_TYPE})') AS topErrors,
        CAST(arrayMap(t -> (t.2, t.1, t.3, t.4), arrayReverseSort(passed_top)), 'Array(${TOP_RULE_TYPE})') AS topBestPractices,

        CAST((arrayMap(i -> toString(i), range(length(passed_rows))), passed_rows), '${TABLE_TYPE}') AS successDetailsTable,
        CAST((arrayMap(i -> toString(i), range(length(failed_rows))), failed_rows), '${TABLE_TYPE}') AS errorsDetailsTable,
        ${topRules('failed')},
        ${topRules('passed')}
    FROM totals AS c
    CROSS JOIN app_counters AS ac
);
`;

  return { query, queryParams };
};
