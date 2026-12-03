import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  extractCurrentAbility,
  extractCurrentPrincipal,
  extractOperationId,
} from './identity-param.decorators.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from './identity.types.js';

function createHttpContext(request: Partial<AuthenticatedRequest>) {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('identity parameter decorators', () => {
  it('returns the authenticated principal and throws 401 when missing', () => {
    const principal = { isSuperAdmin: true } as AuthenticatedPrincipal;
    expect(extractCurrentPrincipal(createHttpContext({ principal }))).toBe(
      principal,
    );
    expect(() => extractCurrentPrincipal(createHttpContext({}))).toThrow(
      expect.objectContaining({ status: 401, code: 'UNAUTHORIZED' }),
    );
  });

  it('extracts ability and validated X-Operation-Id header', () => {
    const ability = {} as AuthenticatedRequest['ability'];
    expect(extractCurrentAbility(createHttpContext({ ability }))).toBe(ability);
    const id = '550e8400-e29b-41d4-a716-446655440000';
    expect(
      extractOperationId(
        createHttpContext({
          get: ((name: string) =>
            name === 'X-Operation-Id'
              ? id
              : undefined) as AuthenticatedRequest['get'],
        }),
      ),
    ).toBe(id);
  });
});
