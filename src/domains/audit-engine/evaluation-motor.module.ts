import { Module } from '@nestjs/common';
import { DiscoveryModule } from './discovery/discovery.module';
import { EvaluationModule } from './evaluation/evaluation.module';
import { ManualEvaluationModule } from './manual-evaluation/manual-evaluation.module';
import { EvaluationUploadModule } from './evaluation-upload/evaluation-upload.module';
import { EvaluationScoreSqlModule } from './evaluation/queries/evaluation-score-sql.module';

@Module({
  imports: [
    DiscoveryModule,
    EvaluationModule,
    EvaluationUploadModule,
    ManualEvaluationModule,
    EvaluationScoreSqlModule,
  ],
  exports: [DiscoveryModule, EvaluationModule, EvaluationUploadModule, ManualEvaluationModule],
})
export class EvaluationMotorModule {}
