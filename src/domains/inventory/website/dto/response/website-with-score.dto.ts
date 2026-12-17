import { Expose } from 'class-transformer';
import { WebsiteDTO } from './website.dto';

/** A website as the reads give it: the list and the detail have the same fields */
export class WebsiteWithScoreDTO extends WebsiteDTO {
  /** Average of the latest score of each page, in the context of who asks. Null when no page has been evaluated yet */
  @Expose()
  avgScore!: number | null;

  /** Total of level A errors in the latest evaluation of each page. Null when no page has been evaluated yet */
  @Expose()
  A!: number | null;

  /** Total of level AA errors */
  @Expose()
  AA!: number | null;

  /** Total of level AAA errors */
  @Expose()
  AAA!: number | null;
}
