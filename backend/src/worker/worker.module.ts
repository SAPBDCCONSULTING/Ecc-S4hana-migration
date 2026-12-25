import { Module } from '@nestjs/common';
import { loggerModule } from '../common/logger';
import { ConfigModule } from '../config/config.module';
import { getEnv } from '../config/env';
import { DatabaseModule } from '../database/database.module';
import { ScanQueueModule } from '../modules/scans/scan-queue';
import { StorageModule } from '../modules/storage/storage.module';
import { InspectionProcessor } from './inspection-processor';
import { ScanPersistence } from './scan-persistence';
import { ScanProcessor } from './scan-processor';
import { ScanReconciler } from './scan-reconciler';
import { ScanWorkerService } from './scan-worker.service';

/** The worker process: no HTTP server, just the scan queue consumer and its housekeeping. */
@Module({
  imports: [ConfigModule, loggerModule(getEnv(), 'worker'), DatabaseModule, StorageModule, ScanQueueModule],
  providers: [InspectionProcessor, ScanPersistence, ScanProcessor, ScanReconciler, ScanWorkerService],
})
export class WorkerModule {}
