import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { loadCatalogue } from '@migrax/rule-engine';
import { type Job, Worker } from 'bullmq';
import { ENV, type Env } from '../config/config.module';
import { redisConnection, SCAN_QUEUE_NAME, type ScanJobData } from '../modules/scans/scan-queue';
import { ScanProcessor } from './scan-processor';
import { ScanReconciler } from './scan-reconciler';

const RECONCILE_EVERY_MS = 60_000;

@Injectable()
export class ScanWorkerService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(ScanWorkerService.name);
  private worker?: Worker<ScanJobData>;
  private reconcileTimer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly processor: ScanProcessor,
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
    await this.worker?.close();
  }
}
