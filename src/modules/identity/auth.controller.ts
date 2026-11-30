import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { AppError } from '../../common/app-error.js';
import {
  AllowMustChangePassword,
  Public,
} from '../../common/auth-decorators.js';
import {
  formatClearedSessionCookie,
  formatSessionCookie,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../../common/tokens.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ConfigService)
    private readonly config: ConfigService<HttpConfiguration, true>,
  ) {}

  private isSecureCookie(): boolean {
    return this.config.get('mode', { infer: true }) === 'production';
  }

  @Public()
  @Get('session')
  async getSession(@Req() request: AuthenticatedRequest) {
    const cookies = parseCookies(request.headers.cookie);
    const principal = await this.identity.resolvePrincipal(
      cookies[SESSION_COOKIE_NAME],
      { touchActivity: false },
    );
    if (!principal) return { data: null };
    return {
      data: this.identity.toSessionPayload(
        principal.session,
        principal.user,
        principal.role,
      ),
    };
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const username = typeof input.username === 'string' ? input.username : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const remember = input.remember === true;
    const userAgent =
      typeof request.headers['user-agent'] === 'string'
        ? request.headers['user-agent']
        : '';
    const ipAddress = request.ip ?? '';

    const { payload, created } = await this.identity.login({
      username,
      password,
      remember,
      userAgent,
      ipAddress,
    });
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(created.rawToken, {
        secure: this.isSecureCookie(),
        maxAgeSeconds: created.cookieMaxAgeSeconds,
      }),
    );
    return { data: payload };
  }

  @AllowMustChangePassword()
  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.identity.logoutCurrent(request.principal!);
    response.setHeader(
      'Set-Cookie',
      formatClearedSessionCookie(this.isSecureCookie()),
    );
    return { data: { revoked: true } };
  }

  @AllowMustChangePassword()
  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const currentPassword =
      typeof input.currentPassword === 'string' ? input.currentPassword : '';
    const newPassword =
      typeof input.newPassword === 'string' ? input.newPassword : '';
    const result = await this.identity.changeOwnPassword(request.principal!, {
      currentPassword,
      newPassword,
    });
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(result.rawToken, {
        secure: this.isSecureCookie(),
        maxAgeSeconds: result.cookieMaxAgeSeconds,
      }),
    );
    return { data: result.payload };
  }

  @Patch('profile')
  async updateProfile(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const displayName =
      typeof input.displayName === 'string' ? input.displayName : '';
    const email =
      input.email === null || input.email === ''
        ? null
        : typeof input.email === 'string'
          ? input.email
          : null;
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError({
        status: 400,
        code: 'INVALID_EMAIL',
        message: '请输入有效的邮箱地址',
        fieldErrors: { email: '请输入有效的邮箱地址' },
      });
    }
    const payload = await this.identity.updateOwnProfile(request.principal!, {
      displayName,
      email,
    });
    return { data: payload };
  }

  @Get('sessions')
  async listSessions(@Req() request: AuthenticatedRequest) {
    const records = await this.identity.listOwnSessions(request.principal!);
    return { data: { records, total: records.length } };
  }

  @Delete('sessions/others')
  async revokeOtherSessions(@Req() request: AuthenticatedRequest) {
    const count = await this.identity.revokeOtherOwnSessions(
      request.principal!,
    );
    return { data: { revokedCount: count } };
  }

  @Delete('sessions')
  async revokeAllSessions(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const count = await this.identity.revokeAllOwnSessions(request.principal!);
    response.setHeader(
      'Set-Cookie',
      formatClearedSessionCookie(this.isSecureCookie()),
    );
    return { data: { revokedCount: count } };
  }

  @Delete('sessions/:id')
  async revokeSession(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.identity.revokeOwnSession(request.principal!, id);
    if (id === request.principal!.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(this.isSecureCookie()),
      );
    }
    return { data: { revoked: true } };
  }
}
