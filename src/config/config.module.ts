import { ConfigModule, registerAs, type ConfigFactory } from '@nestjs/config';
import type {
  DatabaseEntryConfiguration,
  HttpConfiguration,
} from './configuration.js';

export function registerConfiguration(
  configuration: DatabaseEntryConfiguration | HttpConfiguration,
) {
  // AI modified: bind each Nest context to its own validated snapshot, including database-only commands.
  const load: ConfigFactory[] = [
    registerAs('database', () => configuration.database),
    registerAs('logging', () => configuration.logging),
  ];
  if ('http' in configuration) {
    const { mode, authenticatorKey } = configuration;
    load.push(
      () => ({ mode, authenticatorKey }),
      registerAs('http', () => configuration.http),
      registerAs('ai', () => configuration.ai),
      registerAs('auth', () => Object.freeze({ authenticatorKey })),
      registerAs('storage', () => configuration.storage),
      registerAs('extensions', () => configuration.extensions),
      registerAs('scheduler', () => configuration.scheduler),
      registerAs('rateLimit', () => configuration.rateLimit),
    );
  }
  return ConfigModule.forRoot({
    isGlobal: true,
    ignoreEnvFile: true,
    validatePredefined: false,
    skipProcessEnv: true,
    load,
  });
}
