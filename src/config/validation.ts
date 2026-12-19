import { z } from 'zod';

export type RuntimeMode = 'development' | 'production' | 'test';
export type Environment = Readonly<Record<string, string | undefined>>;

export class ConfigurationError extends Error {
  constructor(readonly field: string) {
    super(`Invalid configuration: ${field}`);
  }
}

// AI modified: Zod issues can include raw secrets. Only report the trusted field name.
export function readEnv<T>(
  env: Environment,
  name: string,
  schema: z.ZodType<T>,
  fallback?: NoInfer<T>,
  field = name,
): T {
  const checked = schema.safeParse(env[name] ?? fallback);
  if (!checked.success) throw new ConfigurationError(field);
  return checked.data;
}

export const text = z.string().refine((input) => input.trim().length > 0);
export const literalText = text.refine((input) => !input.includes('${'));

// AI modified: env and YAML share exact boolean and integer rules, without loose coercion.
export const flag = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((input) => input === 'true'),
]);

export function integer(min: number, max: number) {
  return z
    .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.int().min(min).max(max));
}
export const port = integer(1, 65535);
