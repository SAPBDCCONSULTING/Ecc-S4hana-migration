import { Module } from '@nestjs/common';
import { RateLimiter } from '../../common/rate-limiter';
import { AuditModule } from '../audit/audit.module';
import { ScansModule } from '../scans/scans.module';
import { AiController } from './ai.controller';
import { AiCoreModule } from './ai-core';
import { AiQueueModule } from './ai-queue';
import { AiService } from './ai.service';

@Module({
  imports: [AiCoreModule, AiQueueModule, AuditModule, ScansModule],
  controllers: [AiController],
  providers: [AiService, RateLimiter],
})
export class AiModule {}
