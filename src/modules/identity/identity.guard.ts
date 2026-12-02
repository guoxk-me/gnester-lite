import { ERROR_CODES } from '../../common/error-codes.js';
import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../../common/app-error.js';
import {
  ALLOW_MUST_CHANGE_PASSWORD_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSION_KEY,
  AUTH_CONTEXT_MODE_KEY,
  SUPER_ADMIN_ONLY_KEY,
  SKIP_SESSION_ACTIVITY_KEY,
  type PermissionRequirement,
  type AuthContextMode,
} from '../../common/auth-decorators.js';
import {
  AUTH_CONTEXT_HEADER,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../../common/tokens.js';
import { AuthSessionService } from './auth-session.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function assertSameOriginCsrf(request: AuthenticatedRequest): void {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) return;
  const fetchSite = request.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite === 'cross-site') {
    throw new AppError({
      status: 403,
      code: ERROR_CODES.CSRF_REJECTED,
      message: '跨站请求已被拒绝',
    });
  }
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin === 'string' && typeof host === 'string') {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        throw new AppError({
          status: 403,
          code: ERROR_CODES.CSRF_REJECTED,
          message: '请求来源校验未通过',
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError({
        status: 403,
        code: ERROR_CODES.CSRF_REJECTED,
        message: '请求来源无效',
      });
    }
  }
}

@Injectable()
export class IdentityGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthSessionService) private readonly auth: AuthSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    assertSameOriginCsrf(request);

    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );
    if (isPublic) return true;

    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    const principal = await this.auth.resolvePrincipal(rawToken, {
      touchActivity: !this.reflector.getAllAndOverride<boolean>(
        SKIP_SESSION_ACTIVITY_KEY,
        targets,
      ),
    });
    if (!principal) {
      throw new AppError({
        status: 401,
        code: ERROR_CODES.UNAUTHORIZED,
        message: '登录状态已失效，请重新登录',
      });
    }

    const contextMode = this.reflector.getAllAndOverride<AuthContextMode>(
      AUTH_CONTEXT_MODE_KEY,
      targets,
    );
    const headerValue = request.headers[AUTH_CONTEXT_HEADER];
    if (
      contextMode !== 'skip' &&
      (contextMode !== 'optional' || headerValue !== undefined)
    ) {
      const supplied =
        typeof headerValue === 'string' ? headerValue.trim() : '';
      if (!supplied || supplied !== principal.session.authContext) {
        // AI modified: Q222 rejects stale/mismatched authContext without revoking the other valid session.
        throw new AppError({
          status: 409,
          code: ERROR_CODES.AUTH_CONTEXT_MISMATCH,
          message: '登录状态已变化，请重新进入',
        });
      }
    }

    const allowMustChange = this.reflector.getAllAndOverride<boolean>(
      ALLOW_MUST_CHANGE_PASSWORD_KEY,
      targets,
    );
    if (principal.user.mustChangePassword && !allowMustChange) {
      throw new AppError({
        status: 403,
        code: ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        message: '请先修改临时密码后再继续操作',
      });
    }

    const superAdminOnly = this.reflector.getAllAndOverride<boolean>(
      SUPER_ADMIN_ONLY_KEY,
      targets,
    );
    if (superAdminOnly && !principal.isSuperAdmin) {
      throw new AppError({
        status: 403,
        code: ERROR_CODES.FORBIDDEN,
        message: '仅超级管理员可执行此操作',
      });
    }

    const ability = this.auth.createAbilityForPrincipal(principal);

    const requiredPermission =
      this.reflector.getAllAndOverride<PermissionRequirement>(
        REQUIRED_PERMISSION_KEY,
        targets,
      );
    if (
      requiredPermission &&
      !ability.can(
        requiredPermission.action as never,
        requiredPermission.subject as never,
      )
    ) {
      throw new AppError({
        status: 403,
        code: ERROR_CODES.FORBIDDEN,
        message: '当前账号无权执行此操作',
      });
    }

    request.principal = principal;
    request.ability = ability;
    return true;
  }
}
