import { readFileSync } from 'fs';
import {
  AMS,
  MONITOR,
  startClickHouse,
  TestClickHouse,
} from '../../../test/harnesses/clickhouse.test-harness';

describe('ClickHouse schema: evaluations of the AMS and of the Monitor', () => {
  let ch: TestClickHouse;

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
      'viewMonitor',
      'viewObservatoryLookup',
      'viewAmsLookup',
      'viewMonitorLookup',
    ]);
  }, 180_000);

  afterAll(async () => {
    await ch?.stop();
  });

  beforeEach(async () => {
    for (const table of [
      'evaluations',
      'evaluations_temp',
      'latest_page_evaluations',
      'latest_page_evaluations_temp',
    ]) {
      await ch.command(`TRUNCATE TABLE ${table}`);
    }
    await ch.setPages([]);
    await ch.setWebsites([]);
  });

  interface Row {
    context: string;
    id: number;
    page: number;
    date?: string;
    website?: number;
    rule?: string;
    count?: number;
    isDeleted?: number;
    isMigrated?: number;
    version?: number;
  }

  const insertTemp = (rows: Row[]) =>
    ch.clickHouse.insert({
      table: 'evaluations_temp',
      format: 'JSONEachRow',
      values: rows.map((r) => ({
        context: r.context,
        evaluation_id: r.id,
        directories_ids: [],
        institution_id: 1,
        website_id: r.website ?? 1,
        page_id: r.page,
        evaluation_date: `${r.date ?? '2026-03-01'} 10:00:00`,
        score: 5,
        rule_id: r.rule ?? 'r1',
        count: r.count ?? 1,
        rule_result: 'failed',
        is_deleted: r.isDeleted ?? 0,
        is_migrated: r.isMigrated ?? 0,
        ...(r.version === undefined ? {} : { version: r.version }),
      })),
    });

  const insertEvaluations = (rows: Row[]) =>
    ch.clickHouse.insert({
      table: 'evaluations',
      format: 'JSONEachRow',
      values: rows.map((r) => ({
        context: r.context,
        evaluation_id: r.id,
        directories_ids: [],
        institution_id: 1,
        website_id: r.website ?? 1,
        page_id: r.page,
        evaluation_date: `${r.date ?? '2026-01-10'} 10:00:00`,
        score: 5,
        rule_id: r.rule ?? 'r1',
        count: r.count ?? 1,
        rule_result: 'failed',
      })),
    });

  const latestOf = (view: string, where = '1 = 1') =>
    ch.rows<{ page_id: number; evaluation_id: number }>(
      `SELECT page_id, evaluation_id FROM ${view} WHERE ${where} ORDER BY page_id`,
    );

  it('partitions the final table by context and year, and orders every table by context first', async () => {
    const tables = await ch.rows<{ name: string; partition_key: string; sorting_key: string }>(
      `SELECT name, partition_key, sorting_key FROM system.tables
       WHERE database = 'accessibility' AND name IN
         ('evaluations', 'evaluations_temp', 'latest_page_evaluations', 'latest_page_evaluations_temp')
       ORDER BY name`,
    );

    expect(tables).toEqual([
      {
        name: 'evaluations',
        partition_key: '(context, toYear(evaluation_date))',
        sorting_key: 'context, website_id, rule_id, toDate(evaluation_date)',
      },
      {
        name: 'evaluations_temp',
        partition_key: '',
        sorting_key: 'context, website_id, page_id, evaluation_id, rule_id',
      },
      {
        name: 'latest_page_evaluations',
        partition_key: '',
        sorting_key: 'context, website_id, page_id',
      },
      {
        name: 'latest_page_evaluations_temp',
        partition_key: '',
        sorting_key: 'context, website_id, page_id',
      },
    ]);
  });

  it('records the ruleset version only in the evaluations and in the current period', async () => {
    const tables = await ch.rows<{ table: string }>(
      `SELECT table FROM system.columns
       WHERE database = 'accessibility' AND name = 'ruleset_version' ORDER BY table`,
    );

    expect(tables.map((t) => t.table)).toEqual(['evaluations', 'evaluations_temp']);
  });

  it('has the skipping indexes that serve the lookups by evaluation and by page', async () => {
    await ch.refreshLatestTemp();

    expect(
      await ch.rows(
        `SELECT table, name, type FROM system.data_skipping_indices
         WHERE database = 'accessibility' ORDER BY table, name`,
      ),
    ).toEqual([
      { table: 'evaluations', name: 'ix_evaluation_id', type: 'bloom_filter' },
      { table: 'evaluations_temp', name: 'ix_evaluation_id', type: 'bloom_filter' },
      { table: 'latest_page_evaluations', name: 'ix_page', type: 'bloom_filter' },
      { table: 'latest_page_evaluations_temp', name: 'ix_page', type: 'bloom_filter' },
    ]);
  });

  describe('latest evaluation of the current period (refreshable view)', () => {
    it('keeps one row per page and per context, even when a page is in both', async () => {
      await insertTemp([
        { context: AMS, id: 1, page: 10, date: '2026-03-01' },
        { context: AMS, id: 2, page: 10, date: '2026-03-05' },
        { context: MONITOR, id: 3, page: 10, date: '2026-03-02' },
      ]);

      await ch.refreshLatestTemp();

      expect(
        await ch.rows(
          'SELECT context, page_id, evaluation_id FROM latest_page_evaluations_temp ORDER BY context',
        ),
      ).toEqual([
        { context: AMS, page_id: 10, evaluation_id: 2 },
        { context: MONITOR, page_id: 10, evaluation_id: 3 },
      ]);
    });

    it('ignores removed and migrated evaluations, even before the rows are merged', async () => {
      await ch.command('SYSTEM STOP MERGES evaluations_temp');
      await insertTemp([
        { context: MONITOR, id: 1, page: 10, date: '2026-03-01', version: 1000 },
        { context: MONITOR, id: 2, page: 10, date: '2026-03-05', version: 1000 },
        { context: MONITOR, id: 3, page: 11, date: '2026-03-05', version: 1000 },
      ]);
      await insertTemp([
        { context: MONITOR, id: 2, page: 10, date: '2026-03-05', isDeleted: 1, version: 2000 },
        { context: MONITOR, id: 3, page: 11, date: '2026-03-05', isMigrated: 1, version: 2000 },
      ]);

      await ch.refreshLatestTemp();

      expect(
        await ch.rows(
          'SELECT page_id, evaluation_id FROM latest_page_evaluations_temp ORDER BY page_id',
        ),
      ).toEqual([{ page_id: 10, evaluation_id: 1 }]);
    });

    it('counts the failed rules by level', async () => {
      await insertTemp([
        { context: AMS, id: 1, page: 10, rule: 'r1', count: 2 },
        { context: AMS, id: 1, page: 10, rule: 'r2', count: 3 },
        { context: AMS, id: 1, page: 10, rule: 'r3', count: 4 },
      ]);

      await ch.refreshLatestTemp();

      expect(
        await ch.rows(
          `SELECT a_error_count, aa_error_count, aaa_error_count, total_error_count
           FROM latest_page_evaluations_temp`,
        ),
      ).toEqual([
        { a_error_count: 1, aa_error_count: 1, aaa_error_count: 1, total_error_count: 9 },
      ]);
    });
  });

  describe('closed periods (view over the final table)', () => {
    it('carries the context to the latest evaluation of each page', async () => {
      await insertEvaluations([
        { context: AMS, id: 1, page: 10 },
        { context: MONITOR, id: 2, page: 10 },
      ]);

      expect(
        await ch.rows(
          'SELECT context, page_id, evaluation_id FROM latest_page_evaluations ORDER BY context',
        ),
      ).toEqual([
        { context: AMS, page_id: 10, evaluation_id: 1 },
        { context: MONITOR, page_id: 10, evaluation_id: 2 },
      ]);
    });
  });

  describe('views of the latest evaluations', () => {
    const setup = async () => {
      await ch.setPages([
        { id: 10, ams: true, monitor: true, observatory: true },
        { id: 11, ams: true },
        { id: 12, monitor: true },
      ]);
      await insertEvaluations([
        { context: AMS, id: 1, page: 10 },
        { context: AMS, id: 2, page: 11 },
        { context: MONITOR, id: 3, page: 10 },
        { context: MONITOR, id: 4, page: 12 },
      ]);
    };

    it('shows each context only its own evaluations of a page that is in both', async () => {
      await setup();

      expect(await latestOf('v_latest_pages_evaluations_ams')).toEqual([
        { page_id: 10, evaluation_id: 1 },
        { page_id: 11, evaluation_id: 2 },
      ]);
      expect(await latestOf('v_latest_pages_evaluations_monitor')).toEqual([
        { page_id: 10, evaluation_id: 3 },
        { page_id: 12, evaluation_id: 4 },
      ]);
    });

    it('prefers the current period to the closed one, in its own context only', async () => {
      await setup();
      await insertTemp([{ context: MONITOR, id: 5, page: 10, date: '2026-03-05' }]);
      await ch.refreshLatestTemp();

      expect(await latestOf('v_latest_pages_evaluations_monitor', 'page_id = 10')).toEqual([
        { page_id: 10, evaluation_id: 5 },
      ]);
      expect(await latestOf('v_latest_pages_evaluations_ams', 'page_id = 10')).toEqual([
        { page_id: 10, evaluation_id: 1 },
      ]);
    });

    it('leaves out archived, deleted and pages that are not in the context', async () => {
      await ch.setPages([
        { id: 10, monitor: true },
        { id: 11, monitor: true, archived: true },
        { id: 12, monitor: true, deleted: true },
        { id: 13, ams: true },
      ]);
      await insertEvaluations(
        [10, 11, 12, 13].map((page) => ({ context: MONITOR, id: page, page })),
      );

      expect(await latestOf('v_latest_pages_evaluations_monitor')).toEqual([
        { page_id: 10, evaluation_id: 10 },
      ]);
    });

    it('keeps the observatory view to the AMS evaluations of the observatory websites', async () => {
      await setup();
      await ch.setWebsites([{ id: 1, institutionId: 7, observatory: true, directories: [3] }]);
      await ch.command('SYSTEM RELOAD DICTIONARY directories_metadata_dict');

      expect(await latestOf('v_latest_pages_evaluations_observatory')).toEqual([
        { page_id: 10, evaluation_id: 1 },
      ]);
    });
  });
  describe('lookup views', () => {
    const rowsOf = (view: string, where: string) =>
      ch.rows(
        `SELECT website_id, page_id, evaluation_id FROM ${view} WHERE ${where} ORDER BY page_id`,
      );

    it.each([
      ['v_latest_pages_evaluations_ams', 'v_latest_pages_evaluations_ams_lookup', AMS],
      ['v_latest_pages_evaluations_monitor', 'v_latest_pages_evaluations_monitor_lookup', MONITOR],
      [
        'v_latest_pages_evaluations_observatory',
        'v_latest_pages_evaluations_observatory_lookup',
        AMS,
      ],
    ])(
      '%s and its _lookup view return the same rows of a website',
      async (base, byWebsite, context) => {
        await ch.setPages(
          [10, 11, 12, 13, 14].map((id) => ({ id, ams: true, monitor: true, observatory: true })),
        );
        await ch.setWebsites([
          { id: 1, institutionId: 7, observatory: true, directories: [3] },
          { id: 2, institutionId: 7, observatory: true, directories: [3] },
        ]);
        await ch.command('SYSTEM RELOAD DICTIONARY directories_metadata_dict');
        await insertEvaluations([
          { context, id: 1, page: 10, website: 1 },
          { context, id: 2, page: 11, website: 1 },
          { context, id: 3, page: 12, website: 2 },
          { context, id: 4, page: 13, website: 2 },
        ]);
        await insertTemp([
          { context, id: 5, page: 10, website: 1, date: '2026-03-05' },
          { context, id: 6, page: 14, website: 1, date: '2026-03-05' },
          { context, id: 7, page: 12, website: 2, date: '2026-03-05' },
        ]);
        await ch.refreshLatestTemp();

        for (const website of [1, 2]) {
          const where = `website_id = ${website}`;
          const expected = await rowsOf(base, where);
          expect(expected.length).toBeGreaterThan(0);
          expect(await rowsOf(byWebsite, where)).toEqual(expected);
        }
      },
    );

    it('takes the current period of a page and leaves the closed one out', async () => {
      await ch.setPages([{ id: 10, ams: true }]);
      await insertEvaluations([{ context: AMS, id: 1, page: 10 }]);
      await insertTemp([{ context: AMS, id: 2, page: 10, date: '2026-03-05' }]);
      await ch.refreshLatestTemp();

      expect(await rowsOf('v_latest_pages_evaluations_ams_lookup', 'website_id = 1')).toEqual([
        { website_id: 1, page_id: 10, evaluation_id: 2 },
      ]);
    });
  });

  describe('maintenance scripts', () => {
    const statements = (file: string) =>
      readFileSync(`clickhouse/scripts/${file}`, 'utf8')
        .replace(/^--.*$/gm, '')
        .split(/;\s*$/m)
        .map((statement) => statement.trim())
        .filter(Boolean);

    it('reload.sql rebuilds latest_page_evaluations as the materialized view builds it', async () => {
      await insertEvaluations([
        { context: AMS, id: 1, page: 10, rule: 'r1' },
        { context: AMS, id: 1, page: 10, rule: 'r2', count: 4 },
        { context: AMS, id: 2, page: 10, date: '2026-02-10' },
        { context: MONITOR, id: 3, page: 10 },
        { context: MONITOR, id: 4, page: 11, website: 2 },
      ]);
      const read = () =>
        ch.rows(
          `SELECT * FROM latest_page_evaluations FINAL ORDER BY context, website_id, page_id`,
        );
      const viaView = await read();

      for (const statement of statements('reload.sql')) await ch.command(statement);

      expect(viaView).toHaveLength(3);
      expect(await read()).toEqual(viaView);
    });

    it('soft-delete-evaluation.sql removes the evaluation of one context only', async () => {
      await insertTemp([
        { context: AMS, id: 1, page: 10 },
        { context: MONITOR, id: 1, page: 10 },
      ]);

      for (const statement of statements('soft-delete-evaluation.sql')) {
        await ch.clickHouse.command({
          query: statement,
          query_params: { context: MONITOR, evaluationId: 1 },
        });
      }

      expect(
        await ch.rows(
          `SELECT context FROM evaluations_temp FINAL WHERE is_deleted = 0 ORDER BY context`,
        ),
      ).toEqual([{ context: AMS }]);
    });

    it('refresh.sql only names views that the schema creates', () => {
      const schema = readFileSync('clickhouse/schemma/schemma.sql', 'utf8');
      const views = [
        ...statements('refresh.sql')
          .join('\n')
          .matchAll(/REFRESH VIEW (\w+)/g),
      ].map((match) => match[1]);

      expect(views.length).toBeGreaterThan(0);
      for (const view of views) {
        expect(schema).toMatch(
          new RegExp(`CREATE MATERIALIZED VIEW (accessibility\\.)?${view}\\s`),
        );
      }
    });
  });
});
