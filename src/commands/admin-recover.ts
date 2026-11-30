import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { readConfiguration } from '../config/configuration.js';
import { LoggingRuntime } from '../logging/logging.js';
import { IdentityService } from '../modules/identity/identity.service.js';

// AI modified: deployer recovery command generates a temporary password for an existing super-admin and revokes all sessions.
async function main() {
  const username = process.argv[2]?.trim();
  if (!username) {
    throw new Error('Usage: pnpm admin:recover <super-admin-username>');
  }
  const configuration = readConfiguration({ entry: 'http' });
  const logging = new LoggingRuntime(configuration);
  await logging.ready();
  const app = await NestFactory.createApplicationContext(
    AppModule.register(configuration, logging),
    { logger: logging.logger },
  );
  try {
    const identity = app.get(IdentityService);
    const result = await identity.recoverSuperAdmin(username);
    process.stdout.write(
      `Super admin "${username}" recovered and all old sessions revoked.\nTemporary Password (shown once): ${result.temporaryPassword}\nExpires At: ${result.tempPasswordExpiresAt}\n`,
    );
  } finally {
    await app.close();
    await logging.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `admin:recover failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
