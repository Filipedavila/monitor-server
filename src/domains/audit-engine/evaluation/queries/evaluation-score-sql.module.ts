import { Global, Module, Provider } from '@nestjs/common';
import { EvaluationScoreSql } from 'src/domains/inventory/ports/evaluation-score.port';
import { latestEvaluationOfPageSql, latestEvaluationPerPageSql } from './latest-evaluation.queries';

export const EvaluationScoreSqlProvider: Provider<EvaluationScoreSql> = {
  provide: EvaluationScoreSql,
  useValue: {
    latestEvaluationOfPage: latestEvaluationOfPageSql,
    latestEvaluationPerPage: latestEvaluationPerPageSql,
  },
};

/** Global, so that inventory does not have to import the audit engine. */
@Global()
@Module({
  providers: [EvaluationScoreSqlProvider],
  exports: [EvaluationScoreSql],
})
export class EvaluationScoreSqlModule {}
