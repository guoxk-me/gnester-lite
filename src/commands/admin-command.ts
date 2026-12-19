import { NestFactory } from '@nestjs/core';
import { AppError } from '../common/app-error.js';
import { registerConfiguration } from '../config/config.module.js';
import {
  ConfigurationError,
  readConfiguration,
} from '../config/configuration.js';
import { DatabaseModule } from '../database/database.module.js';
import { SuperAdminModule } from '../modules/identity/super-admin.module.js';
import { SuperAdminService } from '../modules/identity/super-admin.service.js';

export async function runAdminCommand(
  command: 'admin:init' | 'admin:recover',
  execute: (admin: SuperAdminService) => Promise<void>,
): Promise<void> {
  try {
    const configuration = readConfiguration({ entry: 'database' });
    // AI modified: keep stdout for the one-time credential and never start the HTTP application's workers.
    const context = await NestFactory.createApplicationContext(
      {
        imports: [
          registerConfiguration(configuration),
          DatabaseModule,
          SuperAdminModule,
        ],
      },
      { logger: false, abortOnError: false },
    );
    try {
      await execute(context.get(SuperAdminService));
    } finally {
      await context.close();
    }
  } catch (error) {
    // AI modified: a driver error can include connection details or SQL parameters.
    const message =
      error instanceof AppError
        ? error.safeMessage
        : error instanceof ConfigurationError
          ? error.message
          : 'Check the database connection and migrations.';
    process.stderr.write(`${command} failed: ${message}\n`);
    process.exitCode = 1;
  }
}
