import { ResourceQuerySet } from '../type';

export const EVALUATIONS_DIRECTORY_COMBINED_LATEST_AMS_CTE = `
    combined_latest AS (
        SELECT * FROM v_latest_pages_evaluations_observatory
    )
`;

export const globalQueries: ResourceQuerySet = {
  summary: `
WITH
   ${EVALUATIONS_DIRECTORY_COMBINED_LATEST_AMS_CTE},

SELECT
    min(f.evaluation_date) AS oldestPageDate,
    max(f.evaluation_date) AS recentPageDate,
    round(avg(f.score), 1) AS score,
    uniqExact(f.page_id) AS pageCount,

    countIf(f.a_error_count > 0 OR f.aa_error_count > 0 OR f.aaa_error_count > 0) AS pagesWithErrorsCount,
    countIf(f.a_error_count = 0 AND f.aa_error_count = 0 AND f.aaa_error_count = 0) AS pagesWithoutErrorsCount,
    
    countIf(f.a_error_count = 0 AND f.aa_error_count > 0) AS pagesWithoutErrorsA,
    countIf(f.a_error_count = 0 AND f.aa_error_count = 0 AND f.aaa_error_count > 0) AS pagesWithoutErrorsAA,
    countIf(f.a_error_count = 0 AND f.aa_error_count = 0 AND f.aaa_error_count = 0) AS pagesWithoutErrorsAAA
FROM combined_latest AS f;
`,
  plotScore: `
    WITH ${EVALUATIONS_DIRECTORY_COMBINED_LATEST_AMS_CTE}
    SELECT
        groupArray(score) AS accessibilityPlotData
    FROM (
        SELECT score
        FROM combined_latest
        ORDER BY score DESC
    );
    `,
  scoreDistribution: `WITH ${EVALUATIONS_DIRECTORY_COMBINED_LATEST_AMS_CTE}, 
   buckets AS (
        SELECT arrayJoin([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) AS bucket
    )
    SELECT 
        groupArray(frequency) AS scoreDistributionFrequency
    FROM (
        SELECT 
            b.bucket,
            countIf(f.page_id != 0 AND least(toUInt8(floor(f.score)), 9) = b.bucket) AS frequency
        FROM buckets AS b
        LEFT JOIN combined_latest AS f ON least(toUInt8(floor(f.score)), 9) = b.bucket
        GROUP BY b.bucket
        ORDER BY b.bucket ASC
);
`,
  scoreMetrics: `WITH
    ${EVALUATIONS_DIRECTORY_COMBINED_LATEST_AMS_CTE},
    plot_data AS (
        SELECT 
            groupArray(score) AS accessibilityPlotData
        FROM (
            SELECT score
            FROM combined_latest
            WHERE page_id != 0
            ORDER BY score DESC
        )
    ),
    buckets AS (
        -- Exatamente 9 baldes: 1 = [1-2[, 2 = [2-3[, ..., 8 = [8-9[, 9 = [9-10]
        SELECT arrayJoin([1, 2, 3, 4, 5, 6, 7, 8, 9]) AS bucket
    ),
    distribution_data AS (
        SELECT 
            groupArray(frequency) AS scoreDistributionFrequency
        FROM (
            SELECT 
                b.bucket,
                countIf(
                    f.page_id != 0 
                    AND b.bucket = multiIf(
                        f.score >= 9.0, 9,
                        f.score < 1.0, 1,
                        toUInt8(floor(f.score))
                    )
                ) AS frequency
            FROM buckets AS b
            LEFT JOIN combined_latest AS f ON 
                b.bucket = multiIf(
                    f.score >= 9.0, 9,
                    f.score < 1.0, 1,
                    toUInt8(floor(f.score))
                )
            GROUP BY b.bucket
            ORDER BY b.bucket ASC
        )
    )
SELECT 
    p.accessibilityPlotData,
    d.scoreDistributionFrequency
FROM plot_data AS p
CROSS JOIN distribution_data AS d;
`,
} as const;
