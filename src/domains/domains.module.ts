import { Module } from '@nestjs/common';
import { IdentityModule } from './identity/identity.module';
import { EvaluationMotorModule } from './audit-engine/evaluation-motor.module';
import { CertificationModule } from './compliance/certification.module';
import { AccessibilityCatalogModule } from './inventory/inventory.module';
import { AllocationModule } from './allocations/allocation.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AssignmentsPort } from './identity/ports/assignments.port';
import { AssignmentsAdapter } from './allocations/relations/assignments/assignments.adapter';

const modules = [
  IdentityModule.register({ provide: AssignmentsPort, useClass: AssignmentsAdapter }),
  EvaluationMotorModule,
  CertificationModule,
  AccessibilityCatalogModule,
  AllocationModule,
  AnalyticsModule,
];

@Module({
  imports: modules,
  exports: modules,
})
export class DomainsModule {}
