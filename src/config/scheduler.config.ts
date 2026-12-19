import { z } from 'zod';
import {
  flag,
  integer,
  readEnv,
  type Environment,
  type RuntimeMode,
} from './validation.js';

const interval = integer(5000, 300000);
export const schedulerDefaults = z.strictObject({
  enabled: flag.optional(),
  pollIntervalMs: interval.default(30_000),
});

export function schedulerConfig(
  env: Environment,
  defaults: z.infer<typeof schedulerDefaults>,
  mode: RuntimeMode,
) {
  // AI modified: scheduled work stays opt-in when running tests.
  return Object.freeze({
    enabled: readEnv(
      env,
      'SCHEDULER_ENABLED',
      flag,
      defaults.enabled ?? mode !== 'test',
    ),
    pollIntervalMs: readEnv(
      env,
      'SCHEDULER_POLL_INTERVAL_MS',
      interval,
      defaults.pollIntervalMs,
    ),
  });
}
