import { applyDecorators } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiProduces,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiExtraModels,
} from '@nestjs/swagger';

import { AppCountersDto } from './dto/app-counter.dto';
import { GlobalMetricsDto } from './dto/global.dto';
import { ScopeAnalyticsResponseDto } from './dto/directory.dto';
import { ExportFormat, ExportResource } from './queries/type';

export const AnalyticsDocs = {
  /* ============================================================
   * Controller-level documentation
   * ============================================================ */
  controller: () =>
    applyDecorators(
      ApiTags('Analytics'),
      ApiBearerAuth('access-token'),
      ApiCookieAuth('refresh-token'),
      ApiExtraModels(AppCountersDto, GlobalMetricsDto, ScopeAnalyticsResponseDto),
      ApiUnauthorizedResponse({
        description: 'Missing, invalid, or expired access token.',
      }),
      ApiForbiddenResponse({
        description:
          'Authenticated but not authorized. Requires role `ADMIN` and FGA relation `AMS_ROLE_VIEWER`.',
      }),
      ApiInternalServerErrorResponse({
        description: 'Unexpected server error.',
      }),
    ),

  /* ============================================================
   * GET /analytics/overview
   * ============================================================ */
  getOverview: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get global application counters',
        description:
          'Returns high-level counters for AMS, Observatory, MyMonitor, and aggregated totals ' +
          '(users, teams, evaluations, pages, etc.). ' +
          'Cached for 60 seconds under key `analytics_overview`.',
      }),
      ApiOkResponse({
        description: 'Application counters retrieved successfully.',
        type: AppCountersDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/tag/:tagId
   * ============================================================ */
  getTagMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get aggregated metrics for a tag',
        description:
          'Returns aggregated accessibility metrics for the given tag, including ' +
          'score distribution, error/best-practice distributions, success and error ' +
          'metric maps, and detail tables. ' +
          'Cached for 60 seconds per `tagId` under key `analytics_tag`.',
      }),
      ApiParam({
        name: 'tagId',
        type: Number,
        required: true,
        example: 12,
        description: 'Numeric ID of the tag.',
      }),
      ApiOkResponse({
        description: 'Tag metrics retrieved successfully.',
        type: ScopeAnalyticsResponseDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/website/:websiteId
   * ============================================================ */
  getWebsiteMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get aggregated metrics for a website',
        description:
          'Returns aggregated accessibility metrics for the given website, including ' +
          'score distribution, error/best-practice distributions, success and error ' +
          'metric maps, and detail tables. ' +
          'Cached for 60 seconds per `websiteId` under key `analytics_website`.',
      }),
      ApiParam({
        name: 'websiteId',
        type: Number,
        required: true,
        example: 305,
        description: 'Numeric ID of the website.',
      }),
      ApiOkResponse({
        description: 'Website metrics retrieved successfully.',
        type: ScopeAnalyticsResponseDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/monitor/website/:websiteId
   * ============================================================ */
  getMonitorWebsiteMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get aggregated metrics for a website of the Monitor',
        description:
          'Same metrics as `GET /analytics/website/:websiteId`, computed over the latest ' +
          'evaluation of each page of the website in the Monitor, as of the request. ' +
          'The response has a single key, `monitor`.',
      }),
      ApiParam({
        name: 'websiteId',
        type: Number,
        required: true,
        example: 305,
        description: 'Numeric ID of the website.',
      }),
      ApiOkResponse({ description: 'Website metrics retrieved successfully.' }),
    ),

  /* ============================================================
   * GET /analytics/institution/:institutionId
   * ============================================================ */
  getInstitutionMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get aggregated metrics for an institution',
        description:
          'Returns aggregated accessibility metrics for the given institution, including ' +
          'score distribution, error/best-practice distributions, success and error ' +
          'metric maps, and detail tables. ' +
          'Cached for 60 seconds per `institutionId` under key `analytics_institution`.',
      }),
      ApiParam({
        name: 'institutionId',
        type: Number,
        required: true,
        example: 88,
        description: 'Numeric ID of the institution.',
      }),
      ApiOkResponse({
        description: 'Institution metrics retrieved successfully.',
        type: ScopeAnalyticsResponseDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/directory/:directoryId
   * ============================================================ */
  getDirectoryMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get aggregated metrics for a directory',
        description:
          'Returns aggregated accessibility metrics for the given directory, including ' +
          'score distribution, error/best-practice distributions, success and error ' +
          'metric maps, and detail tables. ' +
          'Cached for 60 seconds per `directoryId` under key `analytics_directory`.',
      }),
      ApiParam({
        name: 'directoryId',
        type: Number,
        required: true,
        example: 410,
        description: 'Numeric ID of the directory.',
      }),
      ApiOkResponse({
        description: 'Directory metrics retrieved successfully.',
        type: ScopeAnalyticsResponseDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/global
   * ============================================================ */
  getGlobalMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get global aggregated metrics',
        description:
          'Returns platform-wide aggregated accessibility metrics for every application ' +
          '(AMS, Observatory, ...). Includes indicators, conformance, score distribution, ' +
          'and detailed success/error tables per WCAG check. ' +
          'Cached for 600 seconds under key `analytics_global`.',
      }),
      ApiOkResponse({
        description: 'Global aggregated metrics retrieved successfully.',
        type: GlobalMetricsDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/global/website/:websiteId
   * ============================================================ */
  getGlobalWebsiteMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get global aggregated metrics for a website',
        description:
          'Returns platform-wide aggregated accessibility metrics scoped to the given website. ' +
          'Cached for 60 seconds per `websiteId` under key `analytics_global_website`.',
      }),
      ApiParam({
        name: 'websiteId',
        type: Number,
        required: true,
        example: 305,
        description: 'Numeric ID of the website.',
      }),
      ApiOkResponse({
        description: 'Global website metrics retrieved successfully.',
        type: GlobalMetricsDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/global/directory/:directoryId
   * ============================================================ */
  getGlobalDirectoryMetrics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get global aggregated metrics for a directory',
        description:
          'Returns platform-wide aggregated accessibility metrics scoped to the given directory. ' +
          'Cached for 60 seconds per `directoryId` under key `analytics_global_directory`.',
      }),
      ApiParam({
        name: 'directoryId',
        type: Number,
        required: true,
        example: 410,
        description: 'Numeric ID of the directory.',
      }),
      ApiOkResponse({
        description: 'Global directory metrics retrieved successfully.',
        type: GlobalMetricsDto,
      }),
    ),

  /* ============================================================
   * GET /analytics/exports
   * ============================================================ */
  exportAnalytics: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Export analytics report',
        description:
          'Streams the latest evaluation of each page of the requested `resource`, in the requested `format`. ' +
          '`ams` exports every AMS page and `observatory` only the pages of the Observatory. ' +
          '`directory`, `tag`, `institution` and `website` export the AMS pages of that resource, and ' +
          '`latest-pages-evaluation` the latest evaluation of one page: they all need `entityId`. ' +
          'The response is a streamed file with `Transfer-Encoding: chunked` and caching disabled.',
      }),
      ApiQuery({
        name: 'resource',
        enum: ExportResource,
        required: true,
        example: ExportResource.DIRECTORY,
        description: 'What to export.',
      }),
      ApiQuery({
        name: 'format',
        enum: ExportFormat,
        required: true,
        example: ExportFormat.CSV,
        description: 'File format: `csv`, `json` (newline-delimited) or `parquet`.',
      }),
      ApiQuery({
        name: 'entityId',
        type: Number,
        required: false,
        example: 410,
        description:
          'Id of the directory, tag, institution, website or page. Required for every resource except `ams` and `observatory`.',
      }),
      ApiProduces('text/csv', 'application/x-ndjson', 'application/vnd.apache.parquet'),
      ApiOkResponse({
        description: 'Streamed analytics file.',
        content: {
          'text/csv': {
            schema: { type: 'string', format: 'binary' },
          },
          'application/x-ndjson': {
            schema: { type: 'string', format: 'binary' },
          },
          'application/vnd.apache.parquet': {
            schema: { type: 'string', format: 'binary' },
          },
        },
        headers: {
          'Content-Disposition': {
            description:
              'Suggested filename for the download: `<resource>-export-<date>.<extension>`.',
            schema: {
              type: 'string',
              example: 'attachment; filename="directory-export-2026-12-22.csv"',
            },
          },
          'Transfer-Encoding': {
            description: 'Always `chunked` for streamed exports.',
            schema: { type: 'string', example: 'chunked' },
          },
          'Cache-Control': {
            description: 'Explicitly disables caching on export responses.',
            schema: {
              type: 'string',
              example: 'no-cache, no-store, must-revalidate',
            },
          },
        },
      }),
      ApiBadRequestResponse({
        description:
          'Unknown `resource` or `format`, or `entityId` missing for a resource that needs it.',
      }),
    ),
};
