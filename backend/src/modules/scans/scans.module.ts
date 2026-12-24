import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { FindingsService } from './findings.service';
import { ScanQueueModule } from './scan-queue';
import { ScansController } from './scans.controller';
import { ScansService } from './scans.service';

@Module({
  imports: [OrganizationsModule, AuditModule, ScanQueueModule],
  controllers: [ScansController],
  providers: [ScansService, FindingsService],
})
export class ScansModule {}
