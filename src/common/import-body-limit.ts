import type { NestExpressApplication } from '@nestjs/platform-express';
export function registerImportBodyLimit(
  app: Pick<NestExpressApplication, 'useBodyParser'>,
) {
  // AI modified: a full UTF-8 import can exceed the ordinary JSON limit, even within 500 rows.
  app.useBodyParser('json', {
    limit: '2mb',
    type: (request) =>
      request.method === 'POST' &&
      /^application\/json(?:;|$)/i.test(
        request.headers['content-type'] ?? '',
      ) &&
      /^\/api\/(?:ai\/conversations\/[^/]+\/completions|users\/import|dicts\/types\/[^/]+\/items\/import)\/?$/.test(
        (request.url ?? '').split('?')[0]!,
      ),
  });
  app.useBodyParser('json');
}
