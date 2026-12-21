import { z } from 'zod';
import {
  integer,
  literalText,
  readEnv,
  type Environment,
} from './validation.js';

// AI modified: keep credentials out of YAML and allow HTTP only for local model gateways.
const baseUrl = z.url().refine((raw) => {
  const url = new URL(raw);
  return (
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  );
});
const defaultModel = 'deepseek-flash';
export const aiDefaults = z.strictObject({
  baseUrl: baseUrl.default('https://api.deepseek.com'),
  model: literalText.default(defaultModel),
  summaryModel: literalText.optional(),
  maxRequestsPerMinute: integer(1, 1000).default(60),
  maxModelCallsPerRun: integer(1, 100).default(30),
  maxOutputTokens: integer(128, 16384).default(4096),
  dailyTokenLimitPerAccount: integer(1, 1_000_000_000).default(2000000),
  requestTimeoutMs: integer(1000, 300000).default(120000),
});
export function aiConfig(
  env: Environment,
  defaults: z.output<typeof aiDefaults>,
  enabled: boolean,
) {
  // AI modified: selecting OpenAI must not send its key to the default DeepSeek host.
  const endpoint = readEnv(
    env,
    'AI_BASE_URL',
    baseUrl,
    env.AI_PROVIDER === 'openai' &&
      new URL(defaults.baseUrl).hostname === 'api.deepseek.com'
      ? 'https://api.openai.com/v1'
      : defaults.baseUrl,
  );
  const hostname = new URL(endpoint).hostname;
  const provider = readEnv(
    env,
    'AI_PROVIDER',
    z.enum(['deepseek', 'openai', 'openai-compatible']),
    hostname === 'api.deepseek.com'
      ? 'deepseek'
      : hostname === 'api.openai.com'
        ? 'openai'
        : 'openai-compatible',
  );
  const model = readEnv(
    env,
    'AI_MODEL',
    literalText,
    enabled && provider === 'openai' && defaults.model === defaultModel
      ? undefined
      : defaults.model,
  );
  return Object.freeze({
    ...defaults,
    enabled,
    model,
    summaryModel: readEnv(
      env,
      'AI_SUMMARY_MODEL',
      literalText,
      env.AI_MODEL ? model : (defaults.summaryModel ?? model),
    ),
    apiKey: enabled ? readEnv(env, 'AI_API_KEY', literalText) : '',
    baseUrl: endpoint,
    provider,
  });
}
export type AiConfiguration = ReturnType<typeof aiConfig>;
