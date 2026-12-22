import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import Joi from 'joi';

import { monitorCleanupConfigSchema } from 'src/core/config-app/monitor-cleanup.config';
import { MonitorCleanupTask } from './monitor-cleanup.cron';

function configure(env: Record<string, string>) {
  const { value, error } = Joi.object(monitorCleanupConfigSchema).validate(env);
  if (error) throw error;
  return new ConfigService(value);
}

describe('MonitorCleanupTask', () => {
  const logger = { log: jest.fn(), error: jest.fn() };
  const cleanup = { run: jest.fn() };
  let scheduler: SchedulerRegistry;
  let task: MonitorCleanupTask;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: new Date('2026-12-07T12:00:00Z') });
    scheduler = new SchedulerRegistry();
  });

  afterEach(async () => {
    await task.onModuleDestroy();
    jest.useRealTimers();
  });

  function start(env: Record<string, string> = {}) {
    task = new MonitorCleanupTask(logger as never, cleanup as never, configure(env), scheduler);
    task.onModuleInit();
    return Object.fromEntries(
      [...scheduler.getCronJobs()].map(([name, job]) => [name, job.nextDate().toISO()]),
    );
  }

  it('schedules nothing by default', () => {
    expect(start()).toEqual({});
  });

  it.each(['false', ''])('schedules nothing with the flag set to "%s"', (value) => {
    expect(start({ MONITOR_CLEANUP_ENABLED: value })).toEqual({});
  });

  it('runs on the 15th and on the 1st at 03:00 Lisbon time by default', () => {
    expect(start({ MONITOR_CLEANUP_ENABLED: 'true' })).toEqual({
      'monitor-cleanup': '2026-12-15T03:00:00.000+00:00',
    });
  });

  it('reads the cron expression from the configuration, in Lisbon time', () => {
    expect(start({ MONITOR_CLEANUP_ENABLED: 'true', MONITOR_CLEANUP_CRON: '30 4 * 7 1' })).toEqual({
      'monitor-cleanup': '2027-07-05T04:30:00.000+01:00',
    });
  });

  it('runs the cleanup when the cron ticks', async () => {
    start({ MONITOR_CLEANUP_ENABLED: 'true' });

    await task.handleCron();

    expect(cleanup.run).toHaveBeenCalledTimes(1);
  });

  it('logs a failure without throwing, so that the next run tries again', async () => {
    start({ MONITOR_CLEANUP_ENABLED: 'true' });
    cleanup.run.mockRejectedValue(new Error('clickhouse down'));

    await expect(task.handleCron()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(
      'Monitor cleanup failed: clickhouse down',
      expect.any(String),
    );
  });
});
