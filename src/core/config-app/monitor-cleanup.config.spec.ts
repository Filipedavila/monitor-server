import Joi from 'joi';
import { DEFAULT_MONITOR_CLEANUP_CRON, monitorCleanupConfigSchema } from './monitor-cleanup.config';

const validate = (env: Record<string, unknown>) =>
  Joi.object(monitorCleanupConfigSchema).validate(env);

describe('monitorCleanupConfigSchema', () => {
  it('is off, twice a month and monthly unless set', () => {
    expect(validate({}).value).toEqual({
      MONITOR_CLEANUP_ENABLED: false,
      MONITOR_CLEANUP_CRON: DEFAULT_MONITOR_CLEANUP_CRON,
      MONITOR_CLEANUP_PERIOD: 'month',
    });
  });

  it('treats empty values as not set', () => {
    const { value } = validate({
      MONITOR_CLEANUP_ENABLED: '',
      MONITOR_CLEANUP_CRON: '',
      MONITOR_CLEANUP_PERIOD: '',
    });
    expect(value.MONITOR_CLEANUP_ENABLED).toBe(false);
    expect(value.MONITOR_CLEANUP_CRON).toBe(DEFAULT_MONITOR_CLEANUP_CRON);
    expect(value.MONITOR_CLEANUP_PERIOD).toBe('month');
  });

  it('reads the flag as a boolean and accepts a custom cron and period', () => {
    const { value, error } = validate({
      MONITOR_CLEANUP_ENABLED: 'true',
      MONITOR_CLEANUP_CRON: '0 4 * * 1',
      MONITOR_CLEANUP_PERIOD: 'quarter',
    });
    expect(error).toBeUndefined();
    expect(value).toEqual({
      MONITOR_CLEANUP_ENABLED: true,
      MONITOR_CLEANUP_CRON: '0 4 * * 1',
      MONITOR_CLEANUP_PERIOD: 'quarter',
    });
  });

  it.each(['not a cron', '61 * * * *'])('rejects the cron "%s"', (cron) => {
    expect(validate({ MONITOR_CLEANUP_CRON: cron }).error).toBeDefined();
  });

  it.each(['week', 'year', 'MONTH'])('rejects the period "%s"', (period) => {
    expect(validate({ MONITOR_CLEANUP_PERIOD: period }).error).toBeDefined();
  });
});
