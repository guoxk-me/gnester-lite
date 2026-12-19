import { z } from 'zod';
import {
  ConfigurationError,
  flag,
  integer,
  literalText,
  port,
  text,
  readEnv,
  type Environment,
  type RuntimeMode,
} from './validation.js';

const trustProxy = z.union([flag, integer(1, 10)]);
const shutdownTimeout = integer(1000, 120000);
export const httpDefaults = z.strictObject({
  host: literalText.optional(),
  port: port.optional(),
  cookieSecure: flag.optional(),
  trustProxy: trustProxy.default(false),
  shutdownTimeoutMs: shutdownTimeout.default(10_000),
});

export function httpConfig(
  env: Environment,
  defaults: z.infer<typeof httpDefaults>,
  mode: RuntimeMode,
  entry: 'http' | 'database',
) {
  // AI modified: validate supplied HTTP overrides for CLI commands without requiring a listener.
  const host = readEnv(env, 'HOST', text.optional(), defaults.host);
  const listenPort = readEnv(env, 'PORT', port.optional(), defaults.port);
  const policy = {
    trustProxy: readEnv(env, 'TRUST_PROXY', trustProxy, defaults.trustProxy),
    cookieSecure: readEnv(
      env,
      'COOKIE_SECURE',
      flag,
      defaults.cookieSecure ?? mode === 'production',
    ),
    shutdownTimeoutMs: readEnv(
      env,
      'SHUTDOWN_TIMEOUT_MS',
      shutdownTimeout,
      defaults.shutdownTimeoutMs,
    ),
  };
  if (entry === 'database') return;
  if (host === undefined) throw new ConfigurationError('HOST');
  if (listenPort === undefined) throw new ConfigurationError('PORT');
  return Object.freeze({ ...policy, host, port: listenPort });
}
