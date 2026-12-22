import { BadRequestException } from '@nestjs/common';
import {
  AMS,
  startClickHouse,
  TestClickHouse,
} from '../../../test/harnesses/clickhouse.test-harness';
import { AnalyticRepository } from './analytics.repository';
import { ExportQueryRegistryService } from './services/export-query-registry.service';
import { ExportService } from './services/export.service';
import { ExportFormat, ExportResource } from './queries/type';

describe('Analytics exports', () => {
  let ch: TestClickHouse;
  let service: ExportService;

  beforeAll(async () => {
    ch = await startClickHouse([
      'evaluations',
      'latest',
      'latestView',
      'evaluationsTemp',
      'latestTemp',
      'latestTempRefresh',
      'viewObservatory',
      'viewAms',
      'viewAmsLookup',
    ]);
    service = new ExportService(
      new AnalyticRepository(ch.clickHouse),
      new ExportQueryRegistryService(),
    );

    await ch.setPages([
      { id: 101, ams: true, observatory: true },
      { id: 102, ams: true },
      { id: 201, ams: true, observatory: true },
      { id: 301, ams: true, observatory: true },
    ]);
    await ch.setWebsites([
      { id: 1, institutionId: 10, observatory: true, directories: [1], tags: [5] },
      { id: 2, institutionId: 11, directories: [2] },
      { id: 3, institutionId: 10, observatory: true, directories: [1, 2], tags: [5, 6] },
    ]);
    await ch.clickHouse.insert({
      table: 'evaluations',
      format: 'JSONEachRow',
      values: [
        { id: 1, page: 101, website: 1 },
        { id: 2, page: 102, website: 1 },
        { id: 3, page: 201, website: 2 },
        { id: 4, page: 301, website: 3 },
      ].map((r) => ({
        context: AMS,
        evaluation_id: r.id,
        directories_ids: [],
        institution_id: 1,
        website_id: r.website,
        page_id: r.page,
        evaluation_date: '2026-01-10 10:00:00',
        score: 5,
        rule_id: 'r1',
        count: 1,
        rule_result: 'failed',
      })),
    });
  }, 180_000);

  afterAll(async () => {
    await ch?.stop();
  });

  const read = async (stream: NodeJS.ReadableStream): Promise<string> => {
    let text = '';
    for await (const chunk of stream) text += chunk.toString();
    return text;
  };

  const pagesOf = async (resource: ExportResource, entityId?: number): Promise<number[]> => {
    const { stream } = await service.exportResource({
      resource,
      format: ExportFormat.JSON,
      entityId,
    });
    const lines = (await read(stream)).split('\n').filter(Boolean);
    return lines.map((line) => Number(JSON.parse(line).page_id)).sort((a, b) => a - b);
  };

  it.each([
    [ExportResource.DIRECTORY, 1, [101, 102, 301]],
    [ExportResource.DIRECTORY, 2, [201, 301]],
    [ExportResource.TAG, 5, [101, 102, 301]],
    [ExportResource.TAG, 6, [301]],
    [ExportResource.INSTITUTION, 10, [101, 102, 301]],
    [ExportResource.INSTITUTION, 11, [201]],
    [ExportResource.WEBSITE, 1, [101, 102]],
    [ExportResource.LATEST_PAGES_EVALUATION, 101, [101]],
    [ExportResource.LATEST_PAGES_EVALUATION, 201, [201]],
  ])('exports %s %d with the pages of that resource only', async (resource, id, pages) => {
    expect(await pagesOf(resource, id)).toEqual(pages);
  });

  it('exports nothing for a resource that has no pages', async () => {
    expect(await pagesOf(ExportResource.DIRECTORY, 99)).toEqual([]);
  });

  it.each([
    ExportResource.DIRECTORY,
    ExportResource.TAG,
    ExportResource.INSTITUTION,
    ExportResource.WEBSITE,
    ExportResource.LATEST_PAGES_EVALUATION,
  ])('refuses to export %s without an id', (resource) => {
    expect(() => new ExportQueryRegistryService().resolveQuery(resource)).toThrow(
      BadRequestException,
    );
  });

  it('streams the same pages as CSV with a header, and with the file name and type of the format', async () => {
    const result = await service.exportResource({
      resource: ExportResource.WEBSITE,
      format: ExportFormat.CSV,
      entityId: 1,
    });
    const [header, ...rows] = (await read(result.stream)).split('\n').filter(Boolean);

    expect(header).toContain('"page_id"');
    expect(rows).toHaveLength(2);
    expect(result.contentType).toBe('text/csv; charset=utf-8');
    expect(result.filename).toMatch(/^website-export-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('exports every AMS page for ams, and only the Observatory pages for observatory', async () => {
    expect(await pagesOf(ExportResource.AMS)).toEqual([101, 102, 201, 301]);
    expect(await pagesOf(ExportResource.OBSERVATORY)).toEqual([101, 301]);
  });
});
