import { RoleSlug } from 'src/core/authentication/interfaces/types';
import { ROLES_KEY } from 'src/core/authorization/decorators/roles.decorator';
import { FGA_DECORATOR_KEY } from 'src/core/authorization/decorators/fga-authorization.decorator';
import { AMS_ROLE_VIEWER } from 'src/core/authorization/policies/role.policies';
import { WEBSITE_VIEWER } from 'src/core/authorization/policies/website.policies';
import { AnalyticsController } from './analytics.controller';

const policyOf = (handler: (...args: never[]) => unknown) => ({
  roles: Reflect.getMetadata(ROLES_KEY, handler),
  fga: Reflect.getMetadata(FGA_DECORATOR_KEY, handler),
  path: Reflect.getMetadata('path', handler),
});

describe('AnalyticsController access to a website', () => {
  it('gives the AMS metrics of a website only to the administrator, with the AMS role', () => {
    const policy = policyOf(AnalyticsController.prototype.getWebsiteMetrics);

    expect(policy.path).toBe('website/:websiteId');
    expect(policy.roles).toEqual([RoleSlug.ADMIN]);
    expect(policy.fga).toEqual([AMS_ROLE_VIEWER]);
  });

  it('gives the Monitor metrics of a website only to the Monitor role, who can view that website', () => {
    const policy = policyOf(AnalyticsController.prototype.getMonitorWebsiteMetrics);

    expect(policy.path).toBe('monitor/website/:websiteId');
    expect(policy.roles).toEqual([RoleSlug.MONITOR]);
    expect(policy.fga).toEqual([WEBSITE_VIEWER]);
  });
});
