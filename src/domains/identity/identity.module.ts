import { DynamicModule, Module, Provider } from '@nestjs/common';
import { UserModule } from './user/user.module';
import { TeamModule } from './team/team.module';
import { RoleModule } from './role/role.module';

@Module({})
export class IdentityModule {
  /** `assignments` is the provider of `AssignmentsPort`, given by the module that composes the contexts. */
  static register(assignments: Provider): DynamicModule {
    return {
      module: IdentityModule,
      imports: [RoleModule, UserModule.register(assignments), TeamModule.register(assignments)],
      exports: [RoleModule, UserModule, TeamModule],
    };
  }
}
