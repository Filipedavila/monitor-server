import { validateCronExpression } from 'cron';
import Joi from 'joi';

/** 03:00 of the 1st and the 15th, Europe/Lisbon time. */
export const DEFAULT_MONITOR_CLEANUP_CRON = '0 3 1,15 * *';

export const MONITOR_CLEANUP_PERIODS = ['month', 'quarter'] as const;
export type MonitorCleanupPeriod = (typeof MONITOR_CLEANUP_PERIODS)[number];

export const monitorCleanupConfigSchema = {
  MONITOR_CLEANUP_ENABLED: Joi.boolean().empty('').default(false),
  MONITOR_CLEANUP_CRON: Joi.string()
    .empty('')
    .default(DEFAULT_MONITOR_CLEANUP_CRON)
    .custom((value: string, helpers) =>
      validateCronExpression(value).valid ? value : helpers.error('any.invalid'),
    ),
  MONITOR_CLEANUP_PERIOD: Joi.string()
    .empty('')
    .valid(...MONITOR_CLEANUP_PERIODS)
    .default('month'),
};
