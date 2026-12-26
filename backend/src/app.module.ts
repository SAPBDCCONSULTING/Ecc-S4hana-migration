import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { loggerModule } from './common/logger';
import { RedisModule } from './common/redis.module';
import { ConfigModule } from './config/config.module';
import { getEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { AiModule } from './modules/ai/ai.module';
import { AuditModule } from './modules/audit/audit.module';
import { IdentityModule } from './modules/identity/identity.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ReportsModule } from './modules/reports/reports.module';
import { ScansModule } from './modules/scans/scans.module';
import { StorageModule } from './modules/storage/storage.module';

const env = getEnv();

@Module({
  imports: [
    ConfigModule,
    loggerModule(env, 'api'),
    DatabaseModule,
    RedisModule,
    AuditModule,
    OrganizationsModule,
    IdentityModule,
    ProjectsModule,
    StorageModule,
    ScansModule,
    ReportsModule,
    AiModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
