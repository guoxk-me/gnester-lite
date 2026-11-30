import { Module, type DynamicModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import type { HttpConfiguration } from './config/configuration.js';
import { DatabaseModule } from './database/database.module.js';
import type { LoggingRuntime } from './logging/logging.js';
import { LoggingModule } from './logging/logging.module.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';

@Module({})
export class AppModule {
  static register(
    configuration: HttpConfiguration,
    logging: LoggingRuntime,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        // AI modified: Nest consumes only the entry snapshot, with no hidden env loading or fallback.
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          skipProcessEnv: true,
          load: [() => configuration],
        }),
        DatabaseModule,
        LoggingModule.register(logging),
        HealthModule,
        IdentityModule,
      ],
      controllers: [AppController],
      providers: [AppService],
    };
  }
}
