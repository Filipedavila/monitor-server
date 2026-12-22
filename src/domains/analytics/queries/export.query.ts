import { ResourceExportQuery } from './type';

export const SELECT_LATEST_PAGES_EVALUATIONS_OBS = `
        SELECT * FROM v_latest_pages_evaluations_observatory
`;

export const SELECT_LATEST_PAGES_EVALUATIONS_ALL = `
        SELECT * FROM v_latest_pages_evaluations_ams
`;

const SELECT_LATEST_PAGES_EVALUATIONS_LOOKUP = `
        SELECT * FROM v_latest_pages_evaluations_ams_lookup
`;

export const EXPORT_QUERIES: ResourceExportQuery = {
  globalAMS: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_ALL}
  `,

  globalObservatory: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_OBS}
  `,

  globalDirectory: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_ALL}
    WHERE has(dictGetOrDefault('institution_websites_dict', 'directories_ids', website_id, CAST([], 'Array(UInt32)')), {resourceId: UInt32})
    ORDER BY evaluation_date DESC
  `,
  globalWebsite: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_LOOKUP}
    WHERE website_id = {resourceId:String}
    ORDER BY evaluation_date DESC
  `,

  globalEntity: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_ALL}
    WHERE dictGetOrDefault('institution_websites_dict', 'institution_id', website_id, 0) = {resourceId: UInt32}
    ORDER BY evaluation_date DESC
  `,

  globalTag: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_ALL}
    WHERE has(dictGetOrDefault('institution_websites_dict', 'tags_ids', website_id, CAST([], 'Array(Int32)')), {resourceId: Int32})
    ORDER BY evaluation_date DESC
  `,

  latestPageEvaluation: `
    ${SELECT_LATEST_PAGES_EVALUATIONS_LOOKUP}
    WHERE page_id = {resourceId:String}
    ORDER BY evaluation_date DESC
  `,
};
