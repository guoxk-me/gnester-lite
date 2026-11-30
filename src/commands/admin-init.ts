import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { readConfiguration } from '../config/configuration.js';
import { LoggingRuntime } from '../logging/logging.js';
import { IdentityService } from '../modules/identity/identity.service.js';

// AI modified: one-time deployment command creating the initial super-admin with a random temporary password printed once.
async function main() {
  const username = process.argv[2]?.trim() || 'admin';
  const displayName = process.argv[3]?.trim() || '超级管理员';
  const configuration = readConfiguration({ entry: 'http' });
  const logging = new LoggingRuntime(configuration);
  await logging.ready();
  const app = await NestFactory.createApplicationContext(
    AppModule.register(configuration, logging),
    { logger: logging.logger },
  );
  try {
    const identity = app.get(IdentityService);
    const result = await identity.initializeSuperAdmin(username, displayName);
    if (!result.created) {
      process.stdout.write(
        `Super admin already initialized. Skipped creating "${result.username}".\n`,
      );
    } else {
      process.stdout.write(
        `Super admin initialized.\nUsername: ${result.username}\nTemporary Password (shown once): ${result.temporaryPassword}\n`,
      );
    }
  } finally {
    await app.close();
    await logging.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `admin:init failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
