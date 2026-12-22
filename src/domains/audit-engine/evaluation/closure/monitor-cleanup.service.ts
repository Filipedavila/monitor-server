import { ClickHouseClient } from '@clickhouse/client';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Raw } from 'typeorm';

import { CLICKHOUSE_CLIENT } from 'src/core/clickhouse/clickhouse.constants';
import {
  MonitorCleanupPeriod,
  MONITOR_CLEANUP_PERIODS,
} from 'src/core/config-app/monitor-cleanup.config';
import { ContextEnum, getContextIdByCode } from 'src/domains/inventory/context/context.enum';
import { Evaluation } from '../entities/evaluation.entity';
import { EvaluationRepository } from '../evaluation.repository';
import {
  IDS,
  markAsMigratedQuery,
  migrateEvaluationsQuery,
} from '../queries/quarter-closure.queries';

/** Parser limit, in bytes: room for millions of ids. The default is 256 KiB. */
const MAX_QUERY_SIZE = '100000000';

const withIds = (template: string, ids: number[]) => ({
  query: template.replaceAll(IDS, ids.join(',')),
  clickhouse_settings: { max_query_size: MAX_QUERY_SIZE },
});

/** A single array parameter: `In` uses one per id, and Postgres accepts at most 65535. */
const anyOf = (ids: number[]) => Raw((column) => `${column} = ANY(:ids)`, { ids });

interface Candidate {
  id: number;
  website_id: number;
  latest: boolean;
  closed: boolean;
  /** Also belongs to a context other than the Monitor */
  shared: boolean;
}

/** One run at a time, across all instances: the final table is not deduplicated. */
const LOCK_NAME = 'monitor-cleanup';

export interface MonitorCleanupResult {
  frozen: number;
  removed: number;
}

/**
 * Keeps the latest evaluation of each Monitor page in each period and removes the others.
 * The kept ones of periods that ended are frozen and copied to the final ClickHouse table.
 * Evaluations that also belong to another context are not touched.
 */
@Injectable()
export class MonitorCleanupService {
  private readonly logger = new Logger(MonitorCleanupService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CLICKHOUSE_CLIENT) private readonly clickHouse: ClickHouseClient,
    private readonly evaluationRepository: EvaluationRepository,
    private readonly config: ConfigService,
  ) {}

  private period(): MonitorCleanupPeriod {
    const period = this.config.get<string>('MONITOR_CLEANUP_PERIOD') ?? 'month';
    if (!(MONITOR_CLEANUP_PERIODS as readonly string[]).includes(period)) {
      throw new Error(`MONITOR_CLEANUP_PERIOD must be one of ${MONITOR_CLEANUP_PERIODS}`);
    }
    return period as MonitorCleanupPeriod;
  }

  async run(now: Date = new Date()): Promise<MonitorCleanupResult> {
    const period = this.period();
    // The lock belongs to a connection, which stays out of the work below
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = await runner.query(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
        [LOCK_NAME],
      );
      if (!locked) {
        this.logger.warn('Monitor cleanup already running: skipped');
        return { frozen: 0, removed: 0 };
      }
      try {
        return await this.clean(period, now);
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_NAME]);
      }
    } finally {
      await runner.release();
    }
  }

  private async clean(period: MonitorCleanupPeriod, now: Date): Promise<MonitorCleanupResult> {
    const candidates = await this.findCandidates(period, now);
    const toFreeze = candidates.filter((c) => c.latest && c.closed && !c.shared);
    const obsolete = candidates.filter((c) => !c.latest && !c.shared);

    // Analytics data first: nothing is frozen or removed if this fails
    await this.migrate(toFreeze.map((c) => c.id));

    await this.dataSource.transaction(async (manager) => {
      if (toFreeze.length > 0) {
        await manager.update(
          Evaluation,
          { id: anyOf(toFreeze.map((c) => c.id)), frozenAt: IsNull() },
          { frozenAt: new Date() },
        );
      }
      await this.remove(manager, obsolete);
    });

    this.logger.log(`Monitor cleanup: ${toFreeze.length} frozen, ${obsolete.length} removed`);
    return { frozen: toFreeze.length, removed: obsolete.length };
  }

  /** The periods are the ones of Lisbon: GREATEST ignores NULL, as in the AMS closure. */
  private findCandidates(period: MonitorCleanupPeriod, now: Date): Promise<Candidate[]> {
    return this.dataSource.query(
      `
      WITH ranked AS (
        SELECT
          e.id,
          p.website_id,
          date_trunc($1, GREATEST(e.created_at, e.evaluation_date) AT TIME ZONE 'Europe/Lisbon') AS period,
          row_number() OVER (
            PARTITION BY e.page_id,
              date_trunc($1, GREATEST(e.created_at, e.evaluation_date) AT TIME ZONE 'Europe/Lisbon')
            ORDER BY GREATEST(e.created_at, e.evaluation_date) DESC, e.id DESC
          ) = 1 AS latest,
          EXISTS (
            SELECT 1 FROM evaluation_contexts other
            WHERE other.evaluation_id = e.id AND other.context_id <> $3
          ) AS shared
        FROM evaluations e
        INNER JOIN pages p ON p.id = e.page_id
        WHERE e.frozen_at IS NULL
          AND EXISTS (
            SELECT 1 FROM evaluation_contexts monitor
            WHERE monitor.evaluation_id = e.id AND monitor.context_id = $3
          )
      )
      SELECT id, website_id, latest, shared,
             period < date_trunc($1, $2::timestamptz AT TIME ZONE 'Europe/Lisbon') AS closed
      FROM ranked
      `,
      [period, now, getContextIdByCode(ContextEnum.MONITOR)],
    );
  }

  private async migrate(ids: number[]): Promise<void> {
    if (ids.length === 0) return;

    await this.clickHouse.command(withIds(migrateEvaluationsQuery('monitor'), ids));
    await this.clickHouse.command(withIds(markAsMigratedQuery('monitor'), ids));
  }

  private async remove(manager: DataSource['manager'], obsolete: Candidate[]): Promise<void> {
    if (obsolete.length === 0) return;

    const websiteOf = new Map(obsolete.map((c) => [c.id, c.website_id]));
    // Checked again: one may have been frozen in the meantime
    const evaluations = await manager.findBy(Evaluation, {
      id: anyOf([...websiteOf.keys()]),
      frozenAt: IsNull(),
    });
    for (const evaluation of evaluations) {
      await this.evaluationRepository.removeAndQueueCleanup(
        manager,
        evaluation,
        websiteOf.get(evaluation.id)!,
        getContextIdByCode(ContextEnum.MONITOR),
      );
    }
  }
}
