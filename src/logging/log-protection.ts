// AI modified: field redaction cannot clean SQL, credentials or error text embedded in strings.
const blockedFields =
  /recovery[_-]?code|authenticator[_-]?key|otp[_-]?code|password|passwd|secret|token|authorization|cookie|credential|connectionstring|dsn|^headers$|^body$|^payload$|^query$|^parameters$|^request$|^response$|^sql$|^url$|^req$|^res$/i;
const maxText = 2000;
const maxFields = 40;
const maxDepth = 5;

export function logProtection(secrets: readonly string[]) {
  function protectText(text: string): string {
    let safe = text.slice(0, 16000);
    for (const secret of secrets) {
      if (secret) {
        safe = safe.split(secret).join('[REDACTED]');
        const encoded = encodeURIComponent(secret);
        if (encoded !== secret) safe = safe.split(encoded).join('[REDACTED]');
      }
    }
    safe = safe
      .replace(
        /\b(?:postgres(?:ql)?|mysql|redis|https?):\/\/[^\s"'<>]+/gi,
        '[REDACTED_URL]',
      )
      .replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [REDACTED]')
      .replace(
        /((?:recovery[_-]?code|authenticator[_-]?key|otp[_-]?code|password|passwd|secret|token|api[_-]?key|authorization|cookie)\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
        '$1[REDACTED]',
      )
      .replace(
        /\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+TABLE)\b[^\n]*/gi,
        '[REDACTED_SQL]',
      );
    return safe.slice(0, maxText);
  }

  function protectError(
    error: unknown,
    depth = 0,
    seen = new WeakSet<object>(),
  ): unknown {
    if (depth >= 3) return { type: 'Error', message: '[CAUSE_LIMIT]' };
    if (typeof error !== 'object' || error === null)
      return {
        type: 'Error',
        message:
          typeof error === 'string' ? protectText(error) : 'Unknown failure',
      };
    if (seen.has(error)) return { type: 'Error', message: '[CIRCULAR]' };
    seen.add(error);
    // Only approved diagnostic properties are read; driver SQL and arbitrary enumerable fields stay private.
    const read = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      if (descriptor && 'value' in descriptor)
        return descriptor.value as unknown;
      // Node 24 exposes Error.stack through a lazy native accessor. Other getters are not evaluated.
      if (key === 'stack' && error instanceof Error) {
        try {
          return error.stack;
        } catch {
          return undefined;
        }
      }
      return undefined;
    };
    const name = read('name') ?? read('type');
    const message = read('message');
    const stack = read('stack');
    const code = read('code');
    const cause = read('cause');
    const errors = read('errors');
    return {
      type:
        typeof name === 'string'
          ? protectText(name)
          : error instanceof Error
            ? error.constructor.name
            : 'Error',
      message:
        typeof message === 'string' ? protectText(message) : 'Unknown failure',
      ...(typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)
        ? { code }
        : {}),
      ...(typeof stack === 'string'
        ? {
            stack: protectText(
              stack
                .split('\n')
                .filter((line) => /^\s*at\s/.test(line))
                .slice(0, 12)
                .join('\n'),
            ),
          }
        : {}),
      ...(cause !== undefined
        ? { cause: protectError(cause, depth + 1, seen) }
        : {}),
      ...(Array.isArray(errors)
        ? {
            errors: errors
              .slice(0, 3)
              .map((nested: unknown) => protectError(nested, depth + 1, seen)),
          }
        : {}),
    };
  }

  function protectFields(
    input: unknown,
    depth = 0,
    seen = new WeakSet<object>(),
  ): unknown {
    if (typeof input === 'string') return protectText(input);
    if (typeof input === 'number') return Number.isFinite(input) ? input : null;
    if (typeof input === 'boolean' || input === null || input === undefined)
      return input;
    if (typeof input === 'bigint') return String(input);
    if (typeof input !== 'object') return '[UNSUPPORTED]';
    if (input instanceof Error) return protectError(input);
    if (depth >= maxDepth) return '[DEPTH_LIMIT]';
    if (seen.has(input)) return '[CIRCULAR]';
    seen.add(input);
    if (Array.isArray(input))
      return input
        .slice(0, 20)
        .map((entry: unknown) => protectFields(entry, depth + 1, seen));
    const fields: Record<string, unknown> = {};
    for (const [key, descriptor] of Object.entries(
      Object.getOwnPropertyDescriptors(input),
    ).slice(0, maxFields)) {
      if (!('value' in descriptor)) continue;
      const safeKey = protectText(key).slice(0, 100);
      fields[safeKey] = blockedFields.test(key)
        ? '[REDACTED]'
        : /^(err|error)$/i.test(key)
          ? protectError(descriptor.value as unknown)
          : protectFields(descriptor.value as unknown, depth + 1, seen);
    }
    return fields;
  }
  return { protectText, protectError, protectFields };
}
