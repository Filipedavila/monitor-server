import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

import { DEFAULT_MONITOR_CLEANUP_CRON } from 'src/core/config-app/monitor-cleanup.config';
import { MonitorCleanupService } from '../closure/monitor-cleanup.service';

const NAME = 'monitor-cleanup';

/**
 * Schedules the Monitor cleanup, only if MONITOR_CLEANUP_ENABLED is true. Registered here
 * rather than with `@Cron`, which is read before the configuration is loaded.
 */
@Injectable()
export class MonitorCleanupTask implements OnModuleInit, OnModuleDestroy {
  private job?: CronJob;

  constructor(
    private readonly logger: Logger,
    private readonly cleanup: MonitorCleanupService,
    private readonly config: ConfigService,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    if (String(this.config.get('MONITOR_CLEANUP_ENABLED')) !== 'true') {
      this.logger.log(`${NAME} disabled (MONITOR_CLEANUP_ENABLED is not true)`);
      return;
    }

    this.job = CronJob.from({
      cronTime: this.config.get<string>('MONITOR_CLEANUP_CRON', DEFAULT_MONITOR_CLEANUP_CRON),
      timeZone: 'Europe/Lisbon',
      onTick: () => this.handleCron(),
    });
    this.scheduler.addCronJob(NAME, this.job);
    this.job.start();
    this.logger.log(`${NAME} enabled, next run: ${this.job.nextDate().toISO()}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.job?.stop();
  }

  /** A failure is logged and the next run tries again: the cleanup can be repeated. */
  async handleCron(): Promise<void> {
    this.logger.log('Monitor cleanup started');
    try {
      await this.cleanup.run();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error(`Monitor cleanup failed: ${message}`, stack);
    }
  }
}
