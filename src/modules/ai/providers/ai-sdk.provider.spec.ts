import { vi } from 'vitest';
import { aiConfig, aiDefaults } from '../../../config/ai.config.js';
import { AiMessage } from '../ai.entity.js';
import type { Turn } from '../ai.types.js';
import { AiSdkProvider } from './ai-sdk.provider.js';

const turn: Turn = {
  runId: 'run',
  mode: 'execute',
  language: 'zh-CN',
  input: { kind: 'user', text: '调动成员' },
  tools: [
    {
      name: 'move',
      description: 'Move a member',
      risk: 'write',
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
    },
  ],
};
const call = {
  index: 0,
  id: 'move-1',
  type: 'function',
  function: { name: 'move', arguments: '{"id":"1"}' },
};

afterEach(() => vi.unstubAllGlobals());

describe.each(['deepseek', 'openai', 'openai-compatible'])(
  '%s model stream',
  (provider) => {
    function complete(finish: string | null, toolName = 'move') {
      const config = aiConfig(
        {
          AI_API_KEY: 'fixture',
          AI_MODEL: 'fixture',
          AI_PROVIDER: provider,
          AI_BASE_URL: 'http://127.0.0.1:1',
        },
        aiDefaults.parse({}),
        true,
      );
      const frame = {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { ...call, function: { ...call.function, name: toolName } },
              ],
            },
            finish_reason: finish,
          },
        ],
        usage: { prompt_tokens: 21, completion_tokens: 7 },
      };
      // AI modified: exercise the real SDK parser without sending model requests outside the test.
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              'data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n',
              { headers: { 'Content-Type': 'text/event-stream' } },
            ),
        ),
      );
      return new AiSdkProvider(config).complete(
        turn,
        [Object.assign(new AiMessage(), { role: 'user', content: '调动成员' })],
        new AbortController().signal,
        vi.fn(),
        256,
      );
    }

    it('requests approval without running the write on the server', async () => {
      const reply = await complete('tool_calls');
      expect(reply.calls).toEqual([
        {
          name: 'move',
          callId: 'move-1',
          arguments: { id: '1' },
          approvalId: expect.any(String),
        },
      ]);
      expect(reply.usage).toEqual({ promptTokens: 21, completionTokens: 7 });
    });

    it('discards even complete arguments if the provider reaches its token limit', async () => {
      await expect(complete('length')).resolves.toMatchObject({
        limit: true,
        calls: [],
      });
    });

    it('does not publish tool calls if the stream has no finish reason', async () => {
      await expect(complete(null)).rejects.toThrow();
    });

    it('rejects tools outside the current catalog', async () => {
      await expect(complete('tool_calls', 'unknown')).rejects.toThrow();
    });
  },
);
