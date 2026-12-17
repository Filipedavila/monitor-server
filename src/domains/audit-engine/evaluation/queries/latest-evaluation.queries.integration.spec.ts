import {
  AMS,
  createEvaluation,
  createEvaluationContext,
  createPage,
  createWebsite,
  MONITOR,
} from 'test/factories';
import { setupPostgres } from 'test/db/postgres-harness';
import { latestEvaluationOfPageSql, latestEvaluationPerPageSql } from './latest-evaluation.queries';

describe('Latest evaluation of a page (Postgres)', () => {
  const db = setupPostgres();

  let page: number;
  let other: number;

  beforeEach(async () => {
    await db.dataSource.query('TRUNCATE websites CASCADE');
    const websiteId = (await createWebsite(db.dataSource)).id;
    page = (await createPage(db.dataSource, { websiteId })).id;
    other = (await createPage(db.dataSource, { websiteId })).id;
  });

  const evaluate = async (pageId: number, score: string, year: number, contexts = [MONITOR]) => {
    const evaluation = await createEvaluation(db.dataSource, {
      pageId,
      score,
      createdAt: new Date(`${year}-01-01`),
    });
    for (const contextId of contexts) {
      await createEvaluationContext(db.dataSource, { evaluationId: evaluation.id, contextId });
    }
    return evaluation.id;
  };

  const latestOf = async (pageId: number, contextId: number): Promise<number | null> => {
    const [row] = await db.dataSource.query(
      `SELECT (SELECT le.score FROM ${latestEvaluationOfPageSql('p.id', '$2')} le)::float AS score
       FROM pages p WHERE p.id = $1`,
      [pageId, contextId],
    );
    return row.score;
  };

  /** Page id -> score */
  const latestPerPage = async (contextId: number): Promise<Record<number, number>> => {
    const rows: { page_id: number; score: string }[] = await db.dataSource.query(
      `SELECT l.page_id, l.score FROM ${latestEvaluationPerPageSql('$1')} l`,
      [contextId],
    );
    return Object.fromEntries(rows.map((r) => [r.page_id, Number(r.score)]));
  };

  it('is the most recent evaluation of the page', async () => {
    await evaluate(page, '3.0', 2024);
    await evaluate(page, '7.0', 2026);
    await evaluate(page, '5.0', 2025);

    expect(await latestOf(page, MONITOR)).toBe(7);
    expect((await latestPerPage(MONITOR))[page]).toBe(7);
  });

  it('goes back to the one before when the latest is removed', async () => {
    await evaluate(page, '3.0', 2024);
    const latest = await evaluate(page, '7.0', 2026);
    expect(await latestOf(page, MONITOR)).toBe(7);

    await db.dataSource.query('DELETE FROM evaluations WHERE id = $1', [latest]);

    expect(await latestOf(page, MONITOR)).toBe(3);
    expect((await latestPerPage(MONITOR))[page]).toBe(3);
  });

  it('only counts the evaluations of the context', async () => {
    await evaluate(page, '3.0', 2024, [MONITOR]);
    await evaluate(page, '9.0', 2026, [AMS]);

    expect(await latestOf(page, MONITOR)).toBe(3);
    expect(await latestOf(page, AMS)).toBe(9);
    expect((await latestPerPage(MONITOR))[page]).toBe(3);
    expect((await latestPerPage(AMS))[page]).toBe(9);
  });

  it('is nothing for a page never evaluated in the context', async () => {
    await evaluate(page, '9.0', 2026, [AMS]);

    expect(await latestOf(page, MONITOR)).toBeNull();
    expect(await latestOf(other, MONITOR)).toBeNull();
    expect(await latestPerPage(MONITOR)).toEqual({});
  });

  it('gives one row per page, the same as the single-page rule', async () => {
    await evaluate(page, '3.0', 2024);
    await evaluate(page, '4.0', 2025);
    await evaluate(other, '8.0', 2023);
    await evaluate(other, '6.0', 2024, [MONITOR, AMS]);

    expect(await latestPerPage(MONITOR)).toEqual({ [page]: 4, [other]: 6 });
    expect(await latestOf(page, MONITOR)).toBe(4);
    expect(await latestOf(other, MONITOR)).toBe(6);
  });
});
