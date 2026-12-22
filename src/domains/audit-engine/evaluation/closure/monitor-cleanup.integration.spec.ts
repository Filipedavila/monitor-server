import { ClickHouseClient, createClient } from '@clickhouse/client';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'fs';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';

import { Outbox } from 'src/core/outbox/outbox.entity';
import { OutboxService } from 'src/core/outbox/outbox.service';
import { setupPostgres } from 'test/db/postgres-harness';
import {
  AMS,
  createEvaluation,
  createEvaluationContext,
  createPage,
  MONITOR,
} from 'test/factories';
import { MonitorCleanupService } from './monitor-cleanup.service';
import { Evaluation } from '../entities/evaluation.entity';
import { EvaluationRepository } from '../evaluation.repository';
import { EvaluationRegistry } from '../registry/evaluation.registry';
import type { AnalyticsContext } from '../types';

describe('Monitor cleanup (Postgres + ClickHouse)', () => {
  const db = setupPostgres();
  let container: StartedTestContainer;
  let clickHouse: ClickHouseClient;

  beforeAll(async () => {
    container = await new GenericContainer('clickhouse/clickhouse-server:26.6')
      .withEnvironment({
        CLICKHOUSE_USER: 'test',
        CLICKHOUSE_PASSWORD: 'test',
        CLICKHOUSE_DB: 'accessibility',
      })
      .withExposedPorts(8123)
      .withWaitStrategy(Wait.forHttp('/ping', 8123))
      .start();
    clickHouse = createClient({
      url: `http://${container.getHost()}:${container.getMappedPort(8123)}`,
      username: 'test',
      password: 'test',
      database: 'accessibility',
    });
    const schema = readFileSync('clickhouse/schemma/schemma.sql', 'utf8');
    for (const table of ['evaluations', 'evaluations_temp']) {
      const statement = schema.match(new RegExp(`CREATE TABLE ${table} \\([^;]*;`))![0];
      await clickHouse.command({ query: statement.slice(0, -1) });
    }
  }, 180_000);

  afterAll(async () => {
    await clickHouse?.close();
    await container?.stop();
  });

  beforeEach(async () => {
    await db.dataSource.query('TRUNCATE websites, evaluations, outbox RESTART IDENTITY CASCADE');
    for (const table of ['evaluations', 'evaluations_temp']) {
      await clickHouse.command({ query: `TRUNCATE TABLE ${table}` });
    }
  });

  // The 20th of March: February and earlier are over, March is the current month (Lisbon is UTC+0 here)
  const NOW = new Date('2026-03-20T12:00:00Z');

  const repository = () =>
    new EvaluationRepository(
      db.dataSource.getRepository(Evaluation),
      { setContext() {} } as never,
      new ConfigService(),
      {} as never,
      new OutboxService(),
    );
  const service = (period = 'month') =>
    new MonitorCleanupService(db.dataSource, clickHouse, repository(), {
      get: () => period,
    } as never);

  const newPage = async () => (await createPage(db.dataSource, {})).id;
  interface Options {
    contexts?: number[];
    frozenAt?: Date;
    analytics?: AnalyticsContext;
  }
  const newEvaluation = async (
    pageId: number,
    date: string,
    { contexts = [MONITOR], frozenAt, analytics = 'monitor' }: Options = {},
  ) => {
    const when = new Date(date);
    const { id } = await createEvaluation(db.dataSource, {
      pageId,
      createdAt: when,
      evaluationDate: when,
      frozenAt,
    });
    for (const contextId of contexts) {
      await createEvaluationContext(db.dataSource, { evaluationId: id, contextId });
    }
    await clickHouse.insert({
      table: 'evaluations_temp',
      format: 'JSONEachRow',
      values: ['rule-a', 'rule-b'].map((rule_id) => ({
        context: analytics,
        evaluation_id: id,
        directories_ids: [],
        institution_id: 1,
        website_id: 1,
        page_id: pageId,
        evaluation_date: date.slice(0, 19).replace('T', ' '),
        score: 8,
        rule_id,
        count: 1,
        rule_result: 'failed',
      })),
    });
    return id;
  };

  const rows = async <T>(query: string) =>
    (await clickHouse.query({ query, format: 'JSONEachRow' })).json<T>();
  const inFinalTable = async () =>
    (
      await rows<{ id: number; n: string }>(
        "SELECT evaluation_id AS id, count() AS n FROM evaluations WHERE context = 'monitor' GROUP BY id ORDER BY id",
      )
    ).map((r) => [r.id, Number(r.n)]);
  const pendingInTemp = async (context: AnalyticsContext = 'monitor') =>
    (
      await rows<{ id: number }>(
        `SELECT DISTINCT evaluation_id AS id FROM evaluations_temp FINAL
         WHERE context = '${context}' AND is_deleted = 0 AND is_migrated = 0 ORDER BY id`,
      )
    ).map((r) => r.id);

  const evaluations = () => db.dataSource.getRepository(Evaluation).find({ order: { id: 'ASC' } });
  const ids = async () => (await evaluations()).map((e) => e.id);
  const frozen = async () => (await evaluations()).filter((e) => e.frozenAt).map((e) => e.id);
  const removalEvents = async () =>
    (await db.dataSource.getRepository(Outbox).find()).map((e) => e.payload.resourceId);

  it('keeps the latest of each page in each month and freezes the ones of months that ended', async () => {
    const page = await newPage();
    const januaryOld = await newEvaluation(page, '2026-01-05T00:00:00Z');
    const januaryLast = await newEvaluation(page, '2026-01-25T00:00:00Z');
    const februaryOnly = await newEvaluation(page, '2026-02-10T00:00:00Z');
    const marchOld = await newEvaluation(page, '2026-03-02T00:00:00Z');
    const marchLast = await newEvaluation(page, '2026-03-18T00:00:00Z');

    const result = await service().run(NOW);

    expect(result).toEqual({ frozen: 2, removed: 2 });
    expect(await ids()).toEqual([januaryLast, februaryOnly, marchLast]);
    // March has not ended: its latest can still be replaced
    expect(await frozen()).toEqual([januaryLast, februaryOnly]);
    expect(await inFinalTable()).toEqual([
      [januaryLast, 2],
      [februaryOnly, 2],
    ]);
    expect((await pendingInTemp()).sort()).toEqual([januaryOld, marchOld, marchLast].sort());
    expect((await removalEvents()).sort()).toEqual([januaryOld, marchOld].sort());
    expect(marchLast).toBeGreaterThan(marchOld);
  });

  it('works page by page', async () => {
    const first = await newPage();
    const second = await newPage();
    const firstOld = await newEvaluation(first, '2026-02-01T00:00:00Z');
    const firstLatest = await newEvaluation(first, '2026-02-20T00:00:00Z');
    const secondOnly = await newEvaluation(second, '2026-02-01T00:00:00Z');

    await service().run(NOW);

    expect(await ids()).toEqual([firstLatest, secondOnly]);
    expect(await frozen()).toEqual([firstLatest, secondOnly]);
    expect(await removalEvents()).toEqual([firstOld]);
  });

  it('uses the months of Lisbon: 23:30Z on 30 June is already July there', async () => {
    const page = await newPage();
    // In summer Lisbon is UTC+1: 2026-07-01T00:30 there is 2026-06-30T23:30Z
    const june = await newEvaluation(page, '2026-06-30T22:59:59Z');
    const julyFirst = await newEvaluation(page, '2026-06-30T23:30:00Z');

    await service().run(new Date('2026-09-15T12:00:00Z'));

    // Each is the latest of its own month, June and July
    expect(await ids()).toEqual([june, julyFirst]);
    expect(await frozen()).toEqual([june, julyFirst]);
  });

  it('can be run again without changing anything', async () => {
    const page = await newPage();
    await newEvaluation(page, '2026-01-05T00:00:00Z');
    const last = await newEvaluation(page, '2026-01-25T00:00:00Z');

    await service().run(NOW);
    const second = await service().run(NOW);

    expect(second).toEqual({ frozen: 0, removed: 0 });
    expect(await ids()).toEqual([last]);
    expect(await inFinalTable()).toEqual([[last, 2]]);
    expect(await removalEvents()).toHaveLength(1);
  });

  it('does nothing while another run holds the lock, and works once it is released', async () => {
    const page = await newPage();
    await newEvaluation(page, '2026-01-05T00:00:00Z');
    const last = await newEvaluation(page, '2026-01-25T00:00:00Z');
    const other = db.dataSource.createQueryRunner();
    await other.connect();
    await other.query(`SELECT pg_advisory_lock(hashtext('monitor-cleanup'))`);

    try {
      expect(await service().run(NOW)).toEqual({ frozen: 0, removed: 0 });
      expect(await inFinalTable()).toEqual([]);
      expect(await frozen()).toEqual([]);
    } finally {
      await other.query(`SELECT pg_advisory_unlock(hashtext('monitor-cleanup'))`);
      await other.release();
    }

    expect(await service().run(NOW)).toEqual({ frozen: 1, removed: 1 });
    expect(await inFinalTable()).toEqual([[last, 2]]);
  });

  it('releases the lock when the run fails', async () => {
    const page = await newPage();
    await newEvaluation(page, '2026-01-25T00:00:00Z');
    const failing = new MonitorCleanupService(
      db.dataSource,
      { command: () => Promise.reject(new Error('clickhouse down')) } as never,
      repository(),
      { get: () => 'month' } as never,
    );

    await expect(failing.run(NOW)).rejects.toThrow('clickhouse down');

    expect(await service().run(NOW)).toEqual({ frozen: 1, removed: 0 });
  });

  it('does not copy again what an interrupted run already copied', async () => {
    const page = await newPage();
    const last = await newEvaluation(page, '2026-01-25T00:00:00Z');
    await clickHouse.command({
      query: `INSERT INTO evaluations SELECT context, evaluation_id, directories_ids, institution_id,
              website_id, page_id, evaluation_date, score, rule_id, count, rule_result, ruleset_version
              FROM evaluations_temp WHERE context = 'monitor' AND evaluation_id = ${last}`,
    });

    await service().run(NOW);

    expect(await inFinalTable()).toEqual([[last, 2]]);
    expect(await frozen()).toEqual([last]);
  });

  it('with the quarter as period, keeps one per quarter', async () => {
    const page = await newPage();
    const q1Old = await newEvaluation(page, '2026-01-10T00:00:00Z');
    const q1Last = await newEvaluation(page, '2026-03-05T00:00:00Z');
    const q2 = await newEvaluation(page, '2026-04-10T00:00:00Z');

    await service('quarter').run(new Date('2026-05-20T12:00:00Z'));

    expect(await ids()).toEqual([q1Last, q2]);
    expect(await frozen()).toEqual([q1Last]);
    expect(await removalEvents()).toEqual([q1Old]);
  });

  it('does not touch frozen evaluations, the AMS, or evaluations shared with it', async () => {
    const page = await newPage();
    const alreadyFrozen = await newEvaluation(page, '2025-11-01T00:00:00Z', {
      frozenAt: new Date('2025-12-01T00:00:00Z'),
    });
    const amsOnly = await newEvaluation(page, '2026-01-01T00:00:00Z', {
      contexts: [AMS],
      analytics: 'ams',
    });
    const shared = await newEvaluation(page, '2026-01-02T00:00:00Z', {
      contexts: [AMS, MONITOR],
    });
    const monitorLast = await newEvaluation(page, '2026-01-20T00:00:00Z');

    await service().run(NOW);

    expect(await ids()).toEqual([alreadyFrozen, amsOnly, shared, monitorLast]);
    expect(await frozen()).toEqual([alreadyFrozen, monitorLast]);
    expect(await removalEvents()).toEqual([]);
    expect(await pendingInTemp('ams')).toEqual([amsOnly]);
  });

  it('leaves the shared evaluation to the AMS even when it is the latest of the month', async () => {
    const page = await newPage();
    const older = await newEvaluation(page, '2026-01-05T00:00:00Z');
    const shared = await newEvaluation(page, '2026-01-25T00:00:00Z', {
      contexts: [AMS, MONITOR],
    });

    await service().run(NOW);

    // The shared one is the latest, so the older one goes; the shared one is not frozen by the Monitor
    expect(await ids()).toEqual([shared]);
    expect(await frozen()).toEqual([]);
    expect(await removalEvents()).toEqual([older]);
  });

  it('removal events clear the Monitor tables and not the AMS ones, also when delivered twice', async () => {
    const page = await newPage();
    const old = await newEvaluation(page, '2026-01-05T00:00:00Z');
    await newEvaluation(page, '2026-01-25T00:00:00Z');
    // An AMS evaluation with the same id must stay
    await clickHouse.insert({
      table: 'evaluations_temp',
      format: 'JSONEachRow',
      values: [
        {
          context: 'ams',
          evaluation_id: old,
          directories_ids: [],
          institution_id: 1,
          website_id: 1,
          page_id: page,
          evaluation_date: '2026-01-05 00:00:00',
          score: 8,
          rule_id: 'rule-a',
          count: 1,
          rule_result: 'failed',
        },
      ],
    });
    const registry = new EvaluationRegistry(
      clickHouse,
      { delete: jest.fn() } as never,
      {} as never,
    );

    await service().run(NOW);
    // The outbox delivers at least once: the same events are handled twice
    for (let delivery = 0; delivery < 2; delivery++) {
      for (const event of await db.dataSource.getRepository(Outbox).find()) {
        await registry.execute(event.payload.action, event.payload as never);
      }
    }

    expect(await pendingInTemp()).toEqual([]);
    expect(await inFinalTable()).toEqual([[old + 1, 2]]);
    expect(await pendingInTemp('ams')).toEqual([old]);
  });
});
