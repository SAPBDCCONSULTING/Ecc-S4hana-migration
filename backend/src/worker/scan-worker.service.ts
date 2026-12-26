import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { loadCatalogue } from '@migrax/rule-engine';
import { type Job, Worker } from 'bullmq';
import { ENV, type Env } from '../config/config.module';
import {
  INSPECT_QUEUE_NAME,
  type InspectJobData,
  redisConnection,
  SCAN_QUEUE_NAME,
  type ScanJobData,
} from '../modules/scans/scan-queue';
import { InspectionProcessor } from './inspection-processor';
import { ScanProcessor } from './scan-processor';
import { ScanReconciler } from './scan-reconciler';

const RECONCILE_EVERY_MS = 60_000;

@Injectable()
export class ScanWorkerService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(ScanWorkerService.name);
  private worker?: Worker<ScanJobData>;
  private inspector?: Worker<InspectJobData>;
  private reconcileTimer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly processor: ScanProcessor,
    private readonly inspection: InspectionProcessor,
    private readonly reconciler: ScanReconciler,
  ) {}

  onModuleInit(): void {
    // Refuse to start with a broken catalogue: scanning with half the rules would give wrong results silently.
    const catalogue = loadCatalogue(this.env.CATALOGUE_DIR);
    if (catalogue.errors.length > 0) {
      for (const e of catalogue.errors) this.log.error(`${e.file}: ${e.message}`);
      throw new Error(
        `Rule catalogue at ${this.env.CATALOGUE_DIR} has ${catalogue.errors.length} invalid file(s).`,
      );
    }
    this.log.log(
      {
        rules: catalogue.rules.length,
        hash: catalogue.hash.slice(0, 12),
        concurrency: this.env.SCAN_WORKER_CONCURRENCY,
      },
      'Scan worker starting',
    );

    this.worker = new Worker<ScanJobData>(
      SCAN_QUEUE_NAME,
      (job: Job<ScanJobData>) => this.processor.process(job),
      {
        connection: redisConnection(this.env, 'worker'),
        concurrency: this.env.SCAN_WORKER_CONCURRENCY,
        // The heavy work runs in a thread, so the main loop stays free to renew locks well inside this window.
        lockDuration: 60_000,
        maxStalledCount: 1,
      },
    );
    this.worker.on('error', (err) => this.log.error({ err: err.message }, 'Worker connection error'));

    // Inspections read file names only (milliseconds), but hold the ZIP in memory; two at a time is plenty.
    this.inspector = new Worker<InspectJobData>(
      INSPECT_QUEUE_NAME,
      (job: Job<InspectJobData>) => this.inspection.process(job),
      { connection: redisConnection(this.env, 'worker'), concurrency: 2, lockDuration: 60_000 },
    );
    this.inspector.on('error', (err) =>
      this.log.error({ err: err.message }, 'Inspection worker connection error'),
    );

    const reconcile = () =>
      this.reconciler
        .run()
        .catch((err: unknown) => this.log.warn({ err: (err as Error).message }, 'Reconcile failed'));
    void reconcile();
    this.reconcileTimer = setInterval(reconcile, RECONCILE_EVERY_MS);
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    clearInterval(this.reconcileTimer);
    this.log.log({ signal }, 'Scan worker stopping; waiting for active scans');
    await Promise.all([this.worker?.close(), this.inspector?.close()]);
  }
}
