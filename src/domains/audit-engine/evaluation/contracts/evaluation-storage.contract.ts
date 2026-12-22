import { EvaluationFileType, EvaluationIdentifier } from '../types';
import { ReadStream } from 'node:fs';

export interface EvaluationStoragePayload {
  evalIdentifier: EvaluationIdentifier;
  htmlContent: string;
  nodes: any;
  conformance: any;
}

export type EvaluationReadIdentifier = EvaluationIdentifier & { contextId: number };

export interface EvaluationStorage {
  getStream(
    evaluationId: EvaluationReadIdentifier,
    fileType: EvaluationFileType,
  ): Promise<ReadStream>;
  exists(evaluationId: EvaluationReadIdentifier): Promise<boolean>;
  delete(evaluationId: EvaluationIdentifier, storageKeys: string[]): Promise<void>;
}

export const EvaluationStorage = Symbol('EvaluationStorage');
