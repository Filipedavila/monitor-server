import { AnalyticRepository } from '../analytics.repository';
import { AnalyticsService } from '../analytics.service';
import {
  MONITOR,
  startClickHouse,
  TestClickHouse,
} from '../../../../test/harnesses/clickhouse.test-harness';

describe('Monitor website metrics (ClickHouse)', () => {
  let ch: TestClickHouse;
  let service: AnalyticsService;

  beforeAll(async () => {
    ch = await startClickHouse([
      'evaluations',
      'latest',
      'evaluationsTemp',
      'latestTemp',
      'latestTempRefresh',
      'viewMonitorLookup',
    ]);
    service = new AnalyticsService(new AnalyticRepository(ch.clickHouse), undefined as never);
  }, 180_000);

  afterAll(async () => {
    await ch?.stop();
  });

  beforeEach(async () => {
    await ch.command('TRUNCATE TABLE evaluations_temp');
    await ch.command('TRUNCATE TABLE latest_page_evaluations_temp');
    await ch.command('TRUNCATE TABLE latest_page_evaluations');
    await ch.setPages([1, 2].map((id) => ({ id, monitor: true })));
  });

  /** The row of the query, as the SQL returns it (the repository does not map it). */
  const metricsOf = async (websiteId: number) => {
    await ch.refreshLatestTemp();
    return (await service.getMonitorWebsite(websiteId)).monitor as unknown as Record<
      string,
      unknown
    >;
  };

  const evaluation = (id: number, page: number, website: number, date: string, count = 1) =>
    ch.clickHouse.insert({
      table: 'evaluations_temp',
      format: 'JSONEachRow',
      values: [
        {
          context: MONITOR,
          evaluation_id: id,
          directories_ids: [],
          institution_id: 1,
          website_id: website,
          page_id: page,
          evaluation_date: `${date} 10:00:00`,
          score: 6,
          rule_id: 'r1',
          count,
          rule_result: 'failed',
        },
      ],
    });

  it('answers with a single key, monitor, with the same fields as the AMS website', async () => {
    await evaluation(1, 1, 7, '2026-03-01', 2);
    await evaluation(2, 2, 7, '2026-03-02', 3);

    await ch.refreshLatestTemp();
    const response = await service.getMonitorWebsite(7);

    expect(Object.keys(response)).toEqual(['monitor']);
    expect(Object.keys(response.monitor)).toEqual(
      expect.arrayContaining([
        'score',
        'recentPageDate',
        'oldestPageDate',
        'pagesCount',
        'total_pages_evaluated',
        'global_avg_score',
        'total_errors_across_all_pages',
        'pagesWithoutErrorsA',
        'pagesWithoutErrorsAA',
        'pagesWithoutErrorsAAA',
        'scoreDistributionFrequency',
        'topErrors',
        'topBestPractices',
        'successDetailsTable',
        'errorsDetailsTable',
      ]),
    );
    expect(
      Number((response.monitor as unknown as Record<string, unknown>).total_pages_evaluated),
    ).toBe(2);
    expect(
      Number(
        (response.monitor as unknown as Record<string, unknown>).total_errors_across_all_pages,
      ),
    ).toBe(5);
    expect(Number(response.monitor.score)).toBe(6);
  });

  it('counts only the latest evaluation of each page, and only of that website', async () => {
    await evaluation(1, 1, 7, '2026-03-01', 10);
    await evaluation(2, 1, 7, '2026-03-05', 1);
    await evaluation(3, 2, 8, '2026-03-05', 100);

    const monitor = await metricsOf(7);

    expect(Number(monitor.total_pages_evaluated)).toBe(1);
    expect(Number(monitor.total_errors_across_all_pages)).toBe(1);
  });

  it('includes pages of the closed periods that have no evaluation in the current one', async () => {
    await evaluation(1, 1, 7, '2026-03-05', 1);
    await ch.clickHouse.insert({
      table: 'latest_page_evaluations',
      format: 'JSONEachRow',
      values: [
        {
          context: MONITOR,
          website_id: 7,
          page_id: 2,
          evaluation_id: 20,
          evaluation_date: '2026-01-10 10:00:00',
          score: 8,
          aaa_error_count: 0,
          aa_error_count: 0,
          a_error_count: 2,
          total_error_count: 2,
          failed_rules: { r1: 2 },
          warning_rules: {},
          passed_rules: {},
        },
      ],
    });

    const monitor = await metricsOf(7);

    expect(Number(monitor.total_pages_evaluated)).toBe(2);
    expect(Number(monitor.total_errors_across_all_pages)).toBe(3);
  });

  it('is empty for a website with no evaluations, without failing', async () => {
    const monitor = await metricsOf(99);

    expect(monitor?.total_pages_evaluated ?? 0).toBeFalsy();
  });
});
