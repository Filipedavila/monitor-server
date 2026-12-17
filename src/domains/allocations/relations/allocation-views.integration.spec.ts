import { setupPostgres } from 'test/db/postgres-harness';
import {
  createDirectory,
  createDirectoryTags,
  createTag,
  createTagWebsite,
  createWebsite,
} from 'test/factories';
import { EvaluationRepository } from 'src/domains/audit-engine/evaluation/evaluation.repository';

/** The views that Allocations offers to the other contexts. */
describe('Allocations views (Postgres)', () => {
  const db = setupPostgres();

  const newTag = async () => (await createTag(db.dataSource)).id;
  const newWebsite = async (deletedAt?: Date) =>
    (await createWebsite(db.dataSource, deletedAt ? { deletedAt } : {})).id;
  const tag = async (websiteId: number, ...tagIds: number[]) => {
    for (const tagId of tagIds) await createTagWebsite(db.dataSource, { tagId, websiteId });
  };
  const newDirectory = async (strategy: 'UNION' | 'INTERSECTION', tagIds: number[]) => {
    const { id } = await createDirectory(db.dataSource, { tagMatchingStrategy: strategy });
    await createDirectoryTags(db.dataSource, id, tagIds);
    return id;
  };
  const websitesOf = async (directoryId: number): Promise<number[]> => {
    const rows: { website_id: number }[] = await db.dataSource.query(
      'SELECT website_id FROM v_directory_website WHERE directory_id = $1 ORDER BY website_id',
      [directoryId],
    );
    return rows.map((r) => r.website_id);
  };

  describe('v_website_tags', () => {
    it('lists the tags of each website', async () => {
      const [t1, t2] = [await newTag(), await newTag()];
      const website = await newWebsite();
      await tag(website, t1, t2);

      const rows: { tag_id: number }[] = await db.dataSource.query(
        'SELECT tag_id FROM v_website_tags WHERE website_id = $1 ORDER BY tag_id',
        [website],
      );
      expect(rows.map((r) => r.tag_id)).toEqual([t1, t2]);
    });
  });

  describe('v_directory_website', () => {
    it('UNION takes the websites with at least one of the tags', async () => {
      const [t1, t2] = [await newTag(), await newTag()];
      const [both, one] = [await newWebsite(), await newWebsite()];
      await newWebsite(); // no tags
      await tag(both, t1, t2);
      await tag(one, t1);

      expect(await websitesOf(await newDirectory('UNION', [t1, t2]))).toEqual([both, one]);
    });

    it('INTERSECTION takes only the websites with all the tags', async () => {
      const [t1, t2] = [await newTag(), await newTag()];
      const [both, one] = [await newWebsite(), await newWebsite()];
      await tag(both, t1, t2);
      await tag(one, t1);

      expect(await websitesOf(await newDirectory('INTERSECTION', [t1, t2]))).toEqual([both]);
    });

    it('leaves out the removed websites', async () => {
      const t = await newTag();
      const [active, removed] = [await newWebsite(), await newWebsite(new Date())];
      await tag(active, t);
      await tag(removed, t);

      expect(await websitesOf(await newDirectory('UNION', [t]))).toEqual([active]);
    });
  });

  describe('EvaluationRepository.getMetadataForEvaluation', () => {
    const metadata = (websiteId: number) =>
      EvaluationRepository.prototype.getMetadataForEvaluation.call(
        { dataSource: db.dataSource },
        websiteId,
      );

    it('returns the directories the website belongs to, by their strategy', async () => {
      const [t1, t2] = [await newTag(), await newTag()];
      const website = await newWebsite();
      await tag(website, t1);
      const union = await newDirectory('UNION', [t1, t2]);
      await newDirectory('INTERSECTION', [t1, t2]);

      expect((await metadata(website)).directories_ids).toEqual([union]);
    });

    it('returns no directories for a website without tags', async () => {
      expect((await metadata(await newWebsite())).directories_ids).toEqual([]);
    });
  });
});
