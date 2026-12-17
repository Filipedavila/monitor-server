import { SetMetadata, UseInterceptors, applyDecorators } from '@nestjs/common';
import { EntityCacheInterceptor } from '../interceptor/entity-cache.interceptor';
import { CACHE_OPTIONS_KEY, CacheRuleOptions } from '../cache-options';

export function CacheableBy(options: CacheRuleOptions) {
  return applyDecorators(
    SetMetadata(CACHE_OPTIONS_KEY, options),
    UseInterceptors(EntityCacheInterceptor),
  );
}
