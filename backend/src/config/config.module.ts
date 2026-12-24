import { Global, Module } from '@nestjs/common';
import { getEnv, type Env } from './env';

export const ENV = Symbol('ENV');
export type { Env };

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: getEnv }],
  exports: [ENV],
})
export class ConfigModule {}
