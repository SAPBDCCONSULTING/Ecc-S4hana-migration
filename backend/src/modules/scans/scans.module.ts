import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { AccessService } from './access.service';
import { FindingsService } from './findings.service';
import { ScanQueueModule } from './scan-queue';
import { ScansController } from './scans.controller';
import { ScansService } from './scans.service';
import { UploadsService } from './uploads.service';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';

@Module({
  imports: [OrganizationsModule, AuditModule, ScanQueueModule],
  controllers: [ScansController, WorkflowController],
  providers: [AccessService, ScansService, UploadsService, FindingsService, WorkflowService],
  exports: [AccessService, FindingsService],
})
export class ScansModule {}
