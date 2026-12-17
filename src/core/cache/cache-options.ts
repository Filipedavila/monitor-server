export const CACHE_OPTIONS_KEY = 'CACHE_OPTIONS_KEY';

export interface CacheRuleOptions {
  key: string;
  source?: 'path' | 'body' | 'query';
  param?: string;
  ttl?: number;
}
