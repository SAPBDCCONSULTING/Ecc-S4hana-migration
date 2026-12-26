import { Module } from '@nestjs/common';
import { loggerModule } from '../common/logger';
import { ConfigModule } from '../config/config.module';
import { getEnv } from '../config/env';
import { DatabaseModule } from '../database/database.module';
import { AiCoreModule } from '../modules/ai/ai-core';
import { AiQueueModule } from '../modules/ai/ai-queue';
import { AuditModule } from '../modules/audit/audit.module';
import { ScanQueueModule } from '../modules/scans/scan-queue';
import { StorageModule } from '../modules/storage/storage.module';
import { AiProcessor } from './ai-processor';
import { AiWorkerService } from './ai-worker.service';
import { InspectionProcessor } from './inspection-processor';
import { ScanPersistence } from './scan-persistence';
import { ScanProcessor } from './scan-processor';
import { ScanReconciler } from './scan-reconciler';
import { ScanWorkerService } from './scan-worker.service';

/** The worker process: no HTTP server, just the scan, inspection and AI queue consumers and their housekeeping. */
@Module({
  imports: [
    ConfigModule,
    loggerModule(getEnv(), 'worker'),
    DatabaseModule,
    StorageModule,
    ScanQueueModule,
    AiCoreModule,
    AiQueueModule,
    AuditModule,
  ],
  providers: [
    InspectionProcessor,
    ScanPersistence,
    ScanProcessor,
    ScanReconciler,
    ScanWorkerService,
    AiProcessor,
    AiWorkerService,
  ],
})
export class WorkerModule {}
