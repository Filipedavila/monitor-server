import { Test, TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';

import Redis from 'ioredis';
import { REDIS_CLIENT } from 'src/redis/types';
import type { AppModule as AppModuleType } from 'src/app.module';
import { FGA_CLIENT } from 'src/core/authorization/fga.provider';
import { AssignmentsAdapter } from 'src/domains/allocations/relations/assignments/assignments.adapter';
import { AssignmentsPort } from 'src/domains/identity/ports/assignments.port';
import { TeamRepository } from 'src/domains/identity/team/repository/team.repository';
import { UserRepository } from 'src/domains/identity/user/repositories/user.repository';

/**
 * Compiles the whole application: Nest resolves every dependency of every module,
 * so a provider that nobody registers fails here and not at deploy time.
 * It does not call `init()`: no workers, crons or listeners are started.
 */
describe('AppModule (dependency injection)', () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedTestContainer;
  let moduleRef: TestingModule;

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:18-alpine').start();
    redis = await new GenericContainer('redis:7-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
      .start();

    Object.assign(process.env, {
      NODE_ENV: 'test',
      AMS_ENV: 'DEV',
      APP_AUTH_METHOD: 'local',
      SECRET_KEY: 'test-secret',
      REDIS_HOST: redis.getHost(),
      REDIS_PORT: String(redis.getMappedPort(6379)),
      REDIS_DB_BULL: '0',
      REDIS_DB_MONITOR: '1',
      DB_HOST: postgres.getHost(),
      DB_PORT: String(postgres.getPort()),
      DB_USERNAME: postgres.getUsername(),
      DB_PASSWORD: postgres.getPassword(),
      DB_DATABASE: postgres.getDatabase(),
      FGA_API_URL: 'http://localhost:8080',
      FGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      FGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
      AWS_REGION: 'eu-west-1',
    });

    // Loaded only now: the configuration reads the environment when the module is imported
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppModule } = require('src/app.module') as { AppModule: typeof AppModuleType };
    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // The real provider validates a running OpenFGA at startup and exits the process
      .overrideProvider(FGA_CLIENT)
      .useValue({})
      .compile();
  }, 180_000);

  afterAll(async () => {
    // This client is only closed when the process ends, which jest would wait for
    moduleRef?.get<Redis>(REDIS_CLIENT, { strict: false }).disconnect();
    await moduleRef?.close();
    await redis?.stop();
    await postgres?.stop();
  });

  it('resolves every module', () => {
    expect(moduleRef).toBeDefined();
  });

  it('gives the Identity the implementation of Allocations for its port', () => {
    expect(moduleRef.get(AssignmentsPort, { strict: false })).toBeInstanceOf(AssignmentsAdapter);
    expect(moduleRef.get(UserRepository, { strict: false })).toBeDefined();
    expect(moduleRef.get(TeamRepository, { strict: false })).toBeDefined();
  });
});
