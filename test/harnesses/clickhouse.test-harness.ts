import { ClickHouseClient, createClient } from '@clickhouse/client';
import { readFileSync } from 'fs';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';

export const AMS = 'ams';
export const MONITOR = 'monitor';

/** Objects of clickhouse/schemma/schemma.sql, by the text their CREATE starts with. */
export const SCHEMA = {
  evaluations: 'CREATE TABLE evaluations (',
  latest: 'CREATE TABLE accessibility.latest_page_evaluations (',
  latestView: 'CREATE MATERIALIZED VIEW accessibility.mv_latest_page_evaluations\n',
  evaluationsTemp: 'CREATE TABLE evaluations_temp (',
  latestTemp: 'CREATE TABLE latest_page_evaluations_temp (',
  latestTempRefresh: 'CREATE MATERIALIZED VIEW mv_latest_page_evaluations_temp\n',
  viewObservatory: 'CREATE OR REPLACE VIEW v_latest_pages_evaluations_observatory AS',
  viewAms: 'CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_ams AS',
  viewMonitor: 'CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_monitor AS',
  viewObservatoryLookup:
    'CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_observatory_lookup AS',
  viewAmsLookup: 'CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_ams_lookup AS',
  viewMonitorLookup:
    'CREATE OR REPLACE VIEW accessibility.v_latest_pages_evaluations_monitor_lookup AS',
} as const;

export type SchemaObject = keyof typeof SCHEMA;

export interface TestClickHouse {
  clickHouse: ClickHouseClient;
  command: (query: string) => Promise<unknown>;
  rows: <T>(query: string) => Promise<T[]>;
  /** Pages and the contexts they are in, as the dictionary of the Postgres view says. */
  setPages: (pages: TestPage[]) => Promise<void>;
  setWebsites: (websites: TestWebsite[]) => Promise<void>;
  /** Runs the refreshable view and waits for it. */
  refreshLatestTemp: () => Promise<void>;
  stop: () => Promise<void>;
}

export interface TestPage {
  id: number;
  ams?: boolean;
  monitor?: boolean;
  observatory?: boolean;
  archived?: boolean;
  deleted?: boolean;
}

export interface TestWebsite {
  id: number;
  institutionId?: number;
  observatory?: boolean;
  directories?: number[];
  tags?: number[];
}

const statementOf = (schema: string, start: string): string => {
  const from = schema.indexOf(start);
  if (from < 0) throw new Error(`Not in schemma.sql: ${start}`);
  return schema.slice(from, schema.indexOf(';\n', from));
};

export async function startClickHouse(objects: SchemaObject[]): Promise<TestClickHouse> {
  const container: StartedTestContainer = await new GenericContainer(
    'clickhouse/clickhouse-server:26.6',
  )
    .withEnvironment({
      CLICKHOUSE_USER: 'test',
      CLICKHOUSE_PASSWORD: 'test',
      CLICKHOUSE_DB: 'accessibility',
    })
    .withExposedPorts(8123)
    .withWaitStrategy(Wait.forHttp('/ping', 8123))
    .start();
  const clickHouse = createClient({
    url: `http://${container.getHost()}:${container.getMappedPort(8123)}`,
    username: 'test',
    password: 'test',
    database: 'accessibility',
  });
  const command = (query: string) => clickHouse.command({ query });
  const rows = async <T>(query: string) =>
    (await clickHouse.query({ query, format: 'JSONEachRow' })).json<T>();
  const source = (table: string) =>
    `SOURCE(CLICKHOUSE(TABLE '${table}' DB 'accessibility' USER 'test' PASSWORD 'test'))`;

  await command(
    'CREATE TABLE rules (rule_id String, wcag_level String) ENGINE = MergeTree ORDER BY rule_id',
  );
  await command(`INSERT INTO rules VALUES ('r1', 'A'), ('r2', 'AA'), ('r3', 'AAA')`);
  await command(`CREATE DICTIONARY rules_dict (rule_id String, wcag_level String)
    PRIMARY KEY rule_id ${source('rules')} LAYOUT(COMPLEX_KEY_HASHED()) LIFETIME(0)`);
  await command(`CREATE TABLE pages_context (id UInt32, is_in_ams UInt8, is_in_mymonitor UInt8,
    is_in_observatory UInt8, is_archived UInt8, is_deleted UInt8) ENGINE = MergeTree ORDER BY id`);
  await command(`CREATE DICTIONARY pages_context_dict (id UInt32, is_in_ams UInt8,
    is_in_mymonitor UInt8, is_in_observatory UInt8, is_archived UInt8, is_deleted UInt8)
    PRIMARY KEY id ${source('pages_context')} LAYOUT(HASHED()) LIFETIME(0)`);
  await command(`CREATE TABLE websites_info (website_id UInt32, institution_id Nullable(UInt32),
    tags_ids Array(UInt32), directories_ids Array(UInt32), is_in_observatory Boolean)
    ENGINE = MergeTree ORDER BY website_id`);
  await command(`CREATE DICTIONARY institution_websites_dict (website_id UInt32,
    institution_id Nullable(UInt32), tags_ids Array(UInt32), directories_ids Array(UInt32),
    is_in_observatory Boolean)
    PRIMARY KEY website_id ${source('websites_info')} LAYOUT(HASHED()) LIFETIME(0)`);
  await command(`CREATE TABLE directories_info (id UInt16, website_ids Array(UInt32),
    is_in_observatory Boolean) ENGINE = MergeTree ORDER BY id`);
  await command(`CREATE DICTIONARY directories_metadata_dict (id UInt16, website_ids Array(UInt32),
    is_in_observatory Boolean)
    PRIMARY KEY id ${source('directories_info')} LAYOUT(HASHED()) LIFETIME(0)`);

  const schema = readFileSync('clickhouse/schemma/schemma.sql', 'utf8');
  for (const object of objects) await command(statementOf(schema, SCHEMA[object]));

  return {
    clickHouse,
    command,
    rows,
    setPages: async (pages) => {
      await command('TRUNCATE TABLE pages_context');
      if (pages.length) {
        const values = pages.map(
          (p) =>
            `(${p.id}, ${+(p.ams ?? false)}, ${+(p.monitor ?? false)}, ${+(p.observatory ?? false)}, ${+(p.archived ?? false)}, ${+(p.deleted ?? false)})`,
        );
        await command(`INSERT INTO pages_context VALUES ${values.join(',')}`);
      }
      await command('SYSTEM RELOAD DICTIONARY pages_context_dict');
    },
    setWebsites: async (websites) => {
      await command('TRUNCATE TABLE websites_info');
      await command('TRUNCATE TABLE directories_info');
      if (websites.length) {
        const values = websites.map(
          (w) =>
            `(${w.id}, ${w.institutionId ?? 'NULL'}, [${(w.tags ?? []).join(',')}], [${(w.directories ?? []).join(',')}], ${+(w.observatory ?? false)})`,
        );
        await command(`INSERT INTO websites_info VALUES ${values.join(',')}`);
        await command(`INSERT INTO directories_info
          SELECT toUInt16(d), groupArray(website_id), true FROM websites_info
          ARRAY JOIN directories_ids AS d GROUP BY d`);
      }
      await command('SYSTEM RELOAD DICTIONARY institution_websites_dict');
      await command('SYSTEM RELOAD DICTIONARY directories_metadata_dict');
    },
    refreshLatestTemp: async () => {
      await command('SYSTEM REFRESH VIEW mv_latest_page_evaluations_temp');
      await command('SYSTEM WAIT VIEW mv_latest_page_evaluations_temp');
    },
    stop: async () => {
      await clickHouse.close();
      await container.stop();
    },
  };
}
