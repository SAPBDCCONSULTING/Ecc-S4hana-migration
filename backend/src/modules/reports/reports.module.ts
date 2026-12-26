import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ScansModule } from '../scans/scans.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [ScansModule, AuditModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
