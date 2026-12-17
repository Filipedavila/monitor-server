import { DynamicModule, Module, Provider } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { User } from './user.entity';
import { UserRepository } from './repositories/user.repository';
import { RoleModule } from '../role/role.module';

@Module({
  imports: [TypeOrmModule.forFeature([User]), RoleModule],
  exports: [UserService],
  providers: [UserRepository, UserService],
  controllers: [UserController],
})
export class UserModule {
  /** The provider of `AssignmentsPort` comes from outside, so that Identity imports nothing from Allocations. */
  static register(assignments: Provider): DynamicModule {
    return { module: UserModule, providers: [assignments] };
  }
}
