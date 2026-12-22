import { ClickHouseClient } from '@clickhouse/client';
import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { CLICKHOUSE_CLIENT } from 'src/core/clickhouse/clickhouse.constants';
import { REDIS_CLIENT, REDIS_GROUPS, REDIS_STREAMS } from 'src/redis/types';
import { EvaluationStreamConsumer } from './evaluation-stream.consumer';

@Injectable()
export class MonitorEvaluationConsumer extends EvaluationStreamConsumer {
  constructor(
    @Inject(REDIS_CLIENT) redis: Redis,
    @Inject(CLICKHOUSE_CLIENT) clickhouse: ClickHouseClient,
  ) {
    super(redis, clickhouse, {
      stream: REDIS_STREAMS.ANALYTICS_MONITOR_EVALUATION_BUFFER,
      group: REDIS_GROUPS.ANALYTICS_MONITOR_EVALUATION_GROUP,
      context: 'monitor',
    });
  }
}
