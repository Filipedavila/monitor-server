import { Injectable, Logger } from '@nestjs/common';
import { S3Client, GetObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { In, Repository } from 'typeorm';
import {
  ArtifactType,
  EvaluationArtifact,
} from 'src/domains/audit-engine/evaluation/entities/evaluation-artifacts.entity';
import { ReadStream } from 'node:fs';
import { EvaluationIdentifier, EvaluationFileType } from '../../types';
import {
  EvaluationStorage,
  EvaluationReadIdentifier,
} from 'src/domains/audit-engine/evaluation/contracts/evaluation-storage.contract';
import { InjectRepository } from '@nestjs/typeorm';

export class EvaluationFileNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvaluationFileNotFoundError';
  }
}

/** The S3 key of each file is read from evaluation_artifacts, where monitor-evaluations registers it. */
@Injectable()
export class EvaluationS3StorageStrategy implements EvaluationStorage {
  private readonly s3Client: S3Client;
  private readonly bucketName: string;

  constructor(
    private readonly logger: Logger,
    @InjectRepository(EvaluationArtifact)
    private readonly evaluationArtifactRepository: Repository<EvaluationArtifact>,
  ) {
    this.bucketName = process.env.AWS_S3_BUCKET_NAME || '';
    if (!this.bucketName) {
      this.logger.warn('AWS_S3_BUCKET_NAME is not defined in environment variables.');
    }

    this.s3Client = new S3Client({
      region: process.env.AWS_REGION,
    });
  }

  /** S3 has no directories to create: kept to meet the contract. */
  async init(): Promise<void> {
    this.logger.log('EvaluationS3StorageStrategy initialized.');
  }

  private validateFileType(fileType: EvaluationFileType): void {
    if (fileType !== 'html' && fileType !== 'nodes') {
      throw new EvaluationFileNotFoundError(
        `Invalid file type requested: ${fileType}. Must be 'html' or 'nodes'.`,
      );
    }
  }

  private mapToArtifactType(fileType: EvaluationFileType): ArtifactType {
    return fileType === 'html' ? 'html' : 'assertions';
  }

  public async getStream(
    identifier: EvaluationReadIdentifier,
    fileType: EvaluationFileType,
  ): Promise<ReadStream> {
    this.validateFileType(fileType);
    const evaluationId = Number(identifier.evaluationId);
    const artifactType = this.mapToArtifactType(fileType);

    const artifact = await this.evaluationArtifactRepository.findOne({
      where: { contextId: identifier.contextId, evaluationId, artifactType },
      select: { storageKey: true },
    });

    if (!artifact) {
      throw new EvaluationFileNotFoundError(
        `Artifact '${artifactType}' not registered in DB for Evaluation ID: ${evaluationId}`,
      );
    }

    try {
      const response = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: artifact.storageKey,
        }),
      );

      if (!response.Body) {
        throw new EvaluationFileNotFoundError(
          `File body is empty for Evaluation ID: ${evaluationId}`,
        );
      }

      return response.Body as unknown as ReadStream;
    } catch (error: any) {
      if (
        error.name === 'NoSuchKey' ||
        error.name === 'NotFound' ||
        error.$metadata?.httpStatusCode === 404
      ) {
        throw new EvaluationFileNotFoundError(
          `File not found in S3 for Evaluation ID: ${evaluationId}`,
        );
      }
      throw error;
    }
  }

  public async exists(identifier: EvaluationReadIdentifier): Promise<boolean> {
    const found = await this.evaluationArtifactRepository.count({
      where: {
        contextId: identifier.contextId,
        evaluationId: Number(identifier.evaluationId),
        artifactType: In(['html', 'assertions']),
      },
    });
    return found === 2;
  }

  /** The keys come from the caller: by now the artifact rows are gone with the evaluation. */
  async delete(evaluationIdentifier: EvaluationIdentifier, storageKeys: string[]): Promise<void> {
    if (storageKeys.length === 0) {
      return;
    }

    try {
      const s3Response = await this.s3Client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucketName,
          Delete: {
            Objects: storageKeys.map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
      if (s3Response.Errors && s3Response.Errors.length > 0) {
        throw new Error(`S3 partial delete failure: ${JSON.stringify(s3Response.Errors)}`);
      }
      this.logger.log(
        `Evaluation files successfully deleted from S3 for ID: ${evaluationIdentifier.evaluationId}`,
      );
    } catch (error) {
      this.logger.error(
        `Unexpected error deleting evaluation files from S3 for ID: ${evaluationIdentifier.evaluationId}`,
        error,
      );
      throw error;
    }
  }
}
