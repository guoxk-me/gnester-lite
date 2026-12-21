import { z } from 'zod';
import { paginationSchema } from '../../common/request-fields.js';

const name = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const json = z.record(z.string(), z.unknown());
const step = z.strictObject({
  callId: z.string().min(1).max(128),
  status: z.enum(['approved', 'succeeded', 'failed', 'rejected']),
  approvalKey: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  operationId: z.uuidv4().optional(),
  output: json
    .refine((body) => Buffer.byteLength(JSON.stringify(body)) <= 32768)
    .optional(),
});
export const checkpointSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('cancel') }),
  z.strictObject({
    kind: z.literal('steps'),
    steps: z.array(step).min(1).max(32),
  }),
]);
export const titleSchema = z.strictObject({
  title: z.string().trim().min(1).max(128),
});
export const historySchema = paginationSchema({ maxPageSize: 50 }).and(
  z.object({
    q: z.string().trim().max(200).optional(),
    toolName: name.optional(),
    days: z.coerce.number().int().min(1).max(3650).optional(),
  }),
);
// AI modified: bound model inputs and disallow write declarations when replaying read-only runs.
export const turnSchema = z
  .strictObject({
    runId: z.uuidv4(),
    mode: z.enum(['read', 'execute']),
    language: z.enum(['zh-CN', 'en-US']).default('zh-CN'),
    input: z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('user'),
        text: z.string().trim().min(1).max(6000),
      }),
      z.strictObject({ kind: z.literal('resume') }),
      z.strictObject({
        kind: z.literal('tool-results'),
        results: z.array(step).max(32),
      }),
    ]),
    page: z
      .strictObject({
        name: z.string().max(128),
        title: z.string().max(256),
        path: z.string().max(512),
      })
      .optional(),
    tools: z
      .array(
        z.strictObject({
          name,
          description: z.string().max(1024),
          risk: z.enum(['read', 'ui', 'write']),
          parameters: json.refine(
            (schema) => Buffer.byteLength(JSON.stringify(schema)) <= 16384,
          ),
        }),
      )
      .max(64),
  })
  .refine(
    (turn) =>
      new Set(turn.tools.map((tool) => tool.name)).size === turn.tools.length &&
      turn.tools.every(
        (tool) =>
          !['departments_transfer_members', 'announcements_publish'].includes(
            tool.name,
          ) || tool.risk === 'write',
      ) &&
      (turn.mode === 'execute' ||
        turn.tools.every((tool) => tool.risk !== 'write')),
  );
