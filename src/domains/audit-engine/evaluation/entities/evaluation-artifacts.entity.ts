import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Unique,
} from 'typeorm';
import { Evaluation } from './evaluation.entity';
import { Context } from 'src/domains/inventory/context/context.entity';

export type ArtifactType = 'assertions' | 'html' | 'conformance';
@Entity('evaluation_artifacts')
// The table is partitioned by context: a unique key has to include the partition column
@Unique(['contextId', 'storageKey'])
export class EvaluationArtifact {
  @PrimaryColumn({ name: 'context_id', type: 'int' })
  contextId: number;

  @PrimaryColumn({ name: 'evaluation_id', type: 'integer' })
  evaluationId: number;

  @PrimaryColumn({ name: 'artifact_type', type: 'text' })
  artifactType: ArtifactType;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  @Column({ name: 'file_size', type: 'bigint' })
  fileSize: number;

  @Column({ name: 'mime_type', type: 'text' })
  mimeType: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'etag', type: 'text', nullable: true })
  ETag: string;

  @ManyToOne(() => Evaluation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'evaluation_id' })
  evaluation: Evaluation;

  @ManyToOne(() => Context, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'context_id' })
  context: Context;
}
