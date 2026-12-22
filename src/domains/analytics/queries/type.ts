export enum ExportResource {
  AMS = 'ams',
  OBSERVATORY = 'observatory',
  DIRECTORY = 'directory',
  TAG = 'tag',
  WEBSITE = 'website',
  INSTITUTION = 'institution',
  LATEST_PAGES_EVALUATION = 'latest-pages-evaluation',
}

export enum ExportFormat {
  CSV = 'csv',
  JSON = 'json',
  PARQUET = 'parquet',
}

export interface ExportExecutionContext {
  resource: ExportResource;
  format: ExportFormat;
  entityId?: number;
}

export interface FormatMetadata {
  chFormat: 'CSVWithNames' | 'JSONEachRow' | 'Parquet';
  contentType: string;
  extension: string;
}

export interface ResourceQuerySet {
  summary: string;
  plotScore: string;
  scoreDistribution: string;
  scoreMetrics: string;
  metrics?: string;
  rulesLatestQuartiles?: string;
}

export type ExportRegistry = Record<ResourceExportTarget, ResourceExportQuery>;

export type ResourceExportTarget =
  | 'ams'
  | 'observatory'
  | 'directory'
  | 'tag'
  | 'website'
  | 'institution'
  | 'latest-pages-evaluation';

export interface ResourceExportQuery {
  globalAMS: string;
  globalObservatory: string;
  globalDirectory: string;
  globalWebsite: string;
  globalEntity: string;
  globalTag: string;
  latestPageEvaluation: string;
}

export interface FileStreamResult {
  stream: NodeJS.ReadableStream;
  contentType: string;
  filename: string;
}

export type ResourceTarget = 'directory' | 'tag' | 'website' | 'global';

export type ContextTarget = 'ams' | 'observatory';
