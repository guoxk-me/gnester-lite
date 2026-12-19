import { z } from 'zod';
import { readEnv, type Environment } from './validation.js';

const extensionNames = [
  'departments',
  'tasks',
  'dicts',
  'notifications',
  'dashboard',
  'jobs',
  'system-monitor',
  'file-management',
  'imports',
] as const;
export type Extension = (typeof extensionNames)[number];

// AI modified: old configurations keep the full API. A typo must never silently disable a feature.
export const extensionDefaults = z.union([
  z.literal('all').transform(() => [...extensionNames]),
  z.literal('none').transform(() => []),
  z
    .array(z.enum(extensionNames))
    .refine((names) => new Set(names).size === names.length),
]);

const extensionList = z
  .string()
  .transform((list) =>
    list === 'all' || list === 'none'
      ? list
      : list.split(',').map((name) => name.trim()),
  )
  .pipe(extensionDefaults);

export function extensionsConfig(env: Environment, defaults: Extension[]) {
  const enabled =
    env.APP_EXTENSIONS === undefined
      ? defaults
      : readEnv(env, 'APP_EXTENSIONS', extensionList);
  return Object.freeze(enabled);
}
