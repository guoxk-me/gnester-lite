import { ApiData } from '../../openapi/admin-response.js';
import {
  VerifyPasswordDto,
  VerifiedPasswordDto,
  ChangePasswordDto,
  OwnSessionDto,
  UpdateProfileDto,
} from '../../openapi/sessions.dto.js';
import {
  AppErrorResponseDto,
  LoginRequestDto,
  LogoutEnvelopeDto,
  NullableSessionEnvelopeDto,
  SessionEnvelopeDto,
  SessionPayloadDto,
} from '../../openapi/openapi.dto.js';
import { AuditLogDto } from '../../openapi/governance.dto.js';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { readOperationId } from '../../common/complete-write.js';
import { AppError } from '../../common/app-error.js';
import {
  AllowMustChangePassword,
  SkipSessionActivity,
  Public,
} from '../../common/auth-decorators.js';
import {
  formatClearedSessionCookie,
  formatSessionCookie,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../../common/tokens.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { AuthSessionService } from './auth-session.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

@ApiTags('auth')
@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AuthSessionService) private readonly auth: AuthSessionService,
    @Inject(ConfigService)
    private readonly config: ConfigService<HttpConfiguration, true>,
  ) {}

  private isSecureCookie(): boolean {
    return this.config.get('http', { infer: true }).cookieSecure;
  }

  // AI modified: verification is read-only and scoped to the authenticated owner.
  @Get('write-receipts/:operation/:id')
  @ApiData({ type: 'boolean' })
  async writeReceipt(
    @Param('operation') operation: string,
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.auth.hasWriteReceipt(
        request.principal!.user.id,
        operation,
        readOperationId(id)!,
      ),
    };
  }

  @Public()
  @ApiOperation({ security: [{}, { session: [] }] })
  @ApiOkResponse({ type: NullableSessionEnvelopeDto })
  @Get('session')
  async getSession(
    @Req() request: AuthenticatedRequest,
  ): Promise<NullableSessionEnvelopeDto> {
    const cookies = parseCookies(request.headers.cookie);
    const principal = await this.auth.resolvePrincipal(
      cookies[SESSION_COOKIE_NAME],
      { touchActivity: false },
    );
    if (!principal) return { data: null };
    return {
      data: await this.auth.buildSessionPayload(
        principal.session,
        principal.user,
        principal.role,
      ),
    };
  }

  @Public()
  @ApiOperation({ security: [] })
  @ApiBody({ type: LoginRequestDto })
  @ApiOkResponse({ type: SessionEnvelopeDto })
  @ApiBadRequestResponse({ type: AppErrorResponseDto })
  @ApiUnauthorizedResponse({ type: AppErrorResponseDto })
  @ApiForbiddenResponse({ type: AppErrorResponseDto })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionEnvelopeDto> {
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

    const { payload, created } = await this.auth.login({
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

  @Post('verify-password')
  @HttpCode(200)
  @SkipSessionActivity()
  @ApiBody({ type: VerifyPasswordDto })
  @ApiData(VerifiedPasswordDto)
  @ApiBadRequestResponse({ type: AppErrorResponseDto })
  @ApiUnauthorizedResponse({ type: AppErrorResponseDto })
  @ApiForbiddenResponse({ type: AppErrorResponseDto })
  @ApiConflictResponse({ type: AppErrorResponseDto })
  async verifyPassword(
    @Body('password') password: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.auth.verifyOwnPassword(
        request.principal!,
        password,
        request.ip ?? '',
        request.get('user-agent') ?? '',
      ),
    };
  }

  @AllowMustChangePassword()
  @ApiOkResponse({ type: LogoutEnvelopeDto })
  @ApiUnauthorizedResponse({ type: AppErrorResponseDto })
  @ApiForbiddenResponse({ type: AppErrorResponseDto })
  @ApiConflictResponse({ type: AppErrorResponseDto })
  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogoutEnvelopeDto> {
    await this.auth.logoutCurrent(request.principal!);
    response.setHeader(
      'Set-Cookie',
      formatClearedSessionCookie(this.isSecureCookie()),
    );
    return { data: { revoked: true } };
  }

  @AllowMustChangePassword()
  @Post('change-password')
  @HttpCode(200)
  @ApiData(SessionPayloadDto)
  @ApiBody({ type: ChangePasswordDto })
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
    const result = await this.auth.changeOwnPassword(request.principal!, {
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
  @ApiData(SessionPayloadDto)
  @ApiBody({ type: UpdateProfileDto })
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
    let avatarUrl: string | null | undefined = undefined;
    if (Object.hasOwn(input, 'avatarUrl')) {
      if (input.avatarUrl === null || input.avatarUrl === '') {
        avatarUrl = null;
      } else if (
        typeof input.avatarUrl === 'string' &&
        /^\/api\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/content$/i.test(
          input.avatarUrl.trim(),
        )
      ) {
        avatarUrl = input.avatarUrl.trim();
      } else {
        throw new AppError({
          status: 400,
          code: 'INVALID_AVATAR_URL',
          message: '头像地址必须是有效的站内存储文件链接',
          fieldErrors: { avatarUrl: '头像地址必须是有效的站内存储文件链接' },
        });
      }
    }
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError({
        status: 400,
        code: 'INVALID_EMAIL',
        message: '请输入有效的邮箱地址',
        fieldErrors: { email: '请输入有效的邮箱地址' },
      });
    }
    const payload = await this.auth.updateOwnProfile(request.principal!, {
      displayName,
      email,
      avatarUrl,
    });
    return { data: payload };
  }

  @Get('activity')
  @ApiData(AuditLogDto, 200, 'page')
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listOwnActivity(
    @Req() request: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const parsedPage = Number(page);
    const parsedPageSize = Number(pageSize);
    const result = await this.auth.listOwnActivity(request.principal!, {
      page: Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
      pageSize:
        Number.isInteger(parsedPageSize) && parsedPageSize >= 1
          ? Math.min(parsedPageSize, 50)
          : 10,
    });
    return { data: result };
  }

  @Get('sessions')
  @ApiData(OwnSessionDto, 200, 'page')
  async listSessions(@Req() request: AuthenticatedRequest) {
    const records = await this.auth.listOwnSessions(request.principal!);
    return { data: { records, total: records.length } };
  }

  @Delete('sessions/others')
  @ApiData({
    type: 'object',
    required: ['revokedCount'],
    properties: { revokedCount: { type: 'integer' } },
  })
  async revokeOtherSessions(@Req() request: AuthenticatedRequest) {
    const count = await this.auth.revokeOtherOwnSessions(request.principal!);
    return { data: { revokedCount: count } };
  }

  @Delete('sessions')
  @ApiData({
    type: 'object',
    required: ['revokedCount'],
    properties: { revokedCount: { type: 'integer' } },
  })
  async revokeAllSessions(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const count = await this.auth.revokeAllOwnSessions(request.principal!);
    response.setHeader(
      'Set-Cookie',
      formatClearedSessionCookie(this.isSecureCookie()),
    );
    return { data: { revokedCount: count } };
  }

  @Delete('sessions/:id')
  @ApiData({
    type: 'object',
    required: ['revoked'],
    properties: { revoked: { type: 'boolean' } },
  })
  async revokeSession(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.revokeOwnSession(request.principal!, id);
    if (id === request.principal!.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(this.isSecureCookie()),
      );
    }
    return { data: { revoked: true } };
  }
}
