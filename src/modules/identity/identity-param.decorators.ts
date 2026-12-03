import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { readOperationId } from '../../common/complete-write.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import type { AppAbility } from '../access/access.types.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from './identity.types.js';

export function extractCurrentPrincipal(
  ctx: ExecutionContext,
): AuthenticatedPrincipal {
  const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.principal) {
    throw new AppError({
      status: 401,
      code: ERROR_CODES.UNAUTHORIZED,
      message: '登录状态已失效，请重新登录',
    });
  }
  return request.principal;
}

export function extractCurrentAbility(
  ctx: ExecutionContext,
): AppAbility | undefined {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().ability;
}

export function extractOperationId(ctx: ExecutionContext): string | undefined {
  const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  return readOperationId(request.get('X-Operation-Id'));
}

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => extractCurrentPrincipal(ctx),
);

export const CurrentAbility = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => extractCurrentAbility(ctx),
);

export const OperationId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => extractOperationId(ctx),
);
