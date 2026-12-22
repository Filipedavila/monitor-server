import { setupPostgres } from 'test/db/postgres-harness';
import { createEvaluation, createEvaluationArtifact } from 'test/factories';
import { EvaluationArtifact } from '../../entities/evaluation-artifacts.entity';
import {
  EvaluationFileNotFoundError,
  EvaluationS3StorageStrategy,
} from './evaluation-s3-aws-storage.strategy';

describe('EvaluationS3StorageStrategy reads (Postgres)', () => {
  const db = setupPostgres();
  const logger = { setContext() {}, log() {}, error() {}, warn() {}, debug() {} };
  const s3 = { send: jest.fn() };

  const AMS = 1;
  const MONITOR = 2;
  const identifier = (evaluationId: number, contextId: number) => ({
    evaluationId,
    contextId,
    websiteId: 1,
    pageId: 1,
    evaluationDate: '2025-03-01',
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    s3.send.mockResolvedValue({ Body: 'stream' });
    await db.dataSource.query('TRUNCATE websites CASCADE');
  });

  const storage = () => {
    const strategy = new EvaluationS3StorageStrategy(
      logger as never,
      db.dataSource.getRepository(EvaluationArtifact),
    );
    Object.assign(strategy, { s3Client: s3, bucketName: 'bucket' });
    return strategy;
  };
  const artifact = (evaluationId: number, contextId: number, artifactType: 'html' | 'assertions') =>
    createEvaluationArtifact(db.dataSource, {
      evaluationId,
      contextId,
      artifactType,
      storageKey: `evaluations/${contextId === AMS ? 'ams' : 'monitor'}/2025-03-01/1/1_${evaluationId}.${artifactType}`,
    });

  it('reads the key of the context asked for when the evaluation is in both', async () => {
    const evaluation = await createEvaluation(db.dataSource);
    await artifact(evaluation.id, AMS, 'html');
    await artifact(evaluation.id, MONITOR, 'html');

    await storage().getStream(identifier(evaluation.id, MONITOR), 'html');

    expect(s3.send.mock.calls[0][0].input).toEqual({
      Bucket: 'bucket',
      Key: `evaluations/monitor/2025-03-01/1/1_${evaluation.id}.html`,
    });
  });

  it('does not find the file of another context', async () => {
    const evaluation = await createEvaluation(db.dataSource);
    await artifact(evaluation.id, AMS, 'html');

    await expect(storage().getStream(identifier(evaluation.id, MONITOR), 'html')).rejects.toThrow(
      EvaluationFileNotFoundError,
    );
    expect(s3.send).not.toHaveBeenCalled();
  });

  it('maps nodes to the assertions artifact', async () => {
    const evaluation = await createEvaluation(db.dataSource);
    await artifact(evaluation.id, AMS, 'assertions');

    await storage().getStream(identifier(evaluation.id, AMS), 'nodes');

    expect(s3.send.mock.calls[0][0].input.Key).toContain('.assertions');
  });

  it('exists only when html and assertions are registered in that context', async () => {
    const evaluation = await createEvaluation(db.dataSource);
    await artifact(evaluation.id, AMS, 'html');
    expect(await storage().exists(identifier(evaluation.id, AMS))).toBe(false);

    await artifact(evaluation.id, AMS, 'assertions');
    expect(await storage().exists(identifier(evaluation.id, AMS))).toBe(true);
    expect(await storage().exists(identifier(evaluation.id, MONITOR))).toBe(false);
  });
});
