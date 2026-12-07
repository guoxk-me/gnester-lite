import { asRecord, parsePagination } from '../../common/request-parsers.js';
import { ERROR_CODES } from '../../common/error-codes.js';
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
  Header,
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
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { AccountSecurityService } from './account-security.service.js';
import {
  FactorStatusDto,
  AuthenticatorChangeDto,
  FactorResultDto,
  RecoveryCodeRequestDto,
  RecoverAccountDto,
} from '../../openapi/sessions.dto.js';
import { AuthSessionService } from './auth-session.service.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from './identity.types.js';

@ApiTags('auth')
@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AccountSecurityService)
    private readonly accountSecurity: AccountSecurityService,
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.auth.hasWriteReceipt(
        principal.user.id,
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
    const input = asRecord(body);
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
      otpCode: typeof input.otpCode === 'string' ? input.otpCode : undefined,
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

  @Header('Cache-Control', 'private, no-store')
  @Get('factors')
  @SkipSessionActivity()
  @ApiData(FactorStatusDto)
  async factors(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return { data: await this.accountSecurity.status(principal.user.id) };
  }

  @Header('Cache-Control', 'no-store')
  @Post('authenticator')
  @HttpCode(200)
  @ApiBody({ type: AuthenticatorChangeDto })
  @ApiData(FactorResultDto)
  async authenticator(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const input = asRecord(body);
    if (
      typeof input.password !== 'string' ||
      typeof input.otpCode !== 'string' ||
      (input.action !== 'enable' && input.action !== 'disable') ||
      (input.action === 'enable' && typeof input.secret !== 'string')
    )
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '请输入有效的认证器设置',
      });
    return {
      data: await this.accountSecurity.change(
        principal,
        input.password,
        input.otpCode,
        input.action === 'disable'
          ? { kind: 'disable' }
          : { kind: 'enable', secret: String(input.secret) },
      ),
    };
  }

  @Header('Cache-Control', 'no-store')
  @Post('recovery-code')
  @HttpCode(200)
  @ApiBody({ type: RecoveryCodeRequestDto })
  @ApiData(FactorResultDto)
  async recoveryCode(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const input = asRecord(body);
    return {
      data: await this.accountSecurity.change(
        principal,
        typeof input.password === 'string' ? input.password : '',
        typeof input.otpCode === 'string' ? input.otpCode : '',
        { kind: 'recovery' },
      ),
    };
  }

  @Public()
  @ApiOperation({ security: [] })
  @Post('recover')
  @HttpCode(200)
  @ApiBody({ type: RecoverAccountDto })
  @ApiData({
    type: 'object',
    required: ['recovered'],
    properties: { recovered: { type: 'boolean' } },
  })
  async recover(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const input = asRecord(body);
    return {
      data: await this.accountSecurity.recover(
        typeof input.username === 'string' ? input.username : '',
        typeof input.recoveryCode === 'string' ? input.recoveryCode : '',
        typeof input.newPassword === 'string' ? input.newPassword : '',
        request.ip ?? '',
        request.get('user-agent') ?? '',
      ),
    };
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.auth.verifyOwnPassword(
        principal,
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogoutEnvelopeDto> {
    await this.auth.logoutCurrent(principal);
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = asRecord(body);
    const currentPassword =
      typeof input.currentPassword === 'string' ? input.currentPassword : '';
    const newPassword =
      typeof input.newPassword === 'string' ? input.newPassword : '';
    const result = await this.auth.changeOwnPassword(principal, {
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const input = asRecord(body);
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
          code: ERROR_CODES.INVALID_AVATAR_URL,
          message: '头像地址必须是有效的站内存储文件链接',
          fieldErrors: { avatarUrl: '头像地址必须是有效的站内存储文件链接' },
        });
      }
    }
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_EMAIL,
        message: '请输入有效的邮箱地址',
        fieldErrors: { email: '请输入有效的邮箱地址' },
      });
    }
    const payload = await this.auth.updateOwnProfile(principal, {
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.auth.listOwnActivity(
      principal,
      parsePagination(
        { page, pageSize },
        { defaultPageSize: 10, maxPageSize: 50 },
      ),
    );
    return { data: result };
  }

  @Get('sessions')
  @ApiData(OwnSessionDto, 200, 'page')
  async listSessions(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const records = await this.auth.listOwnSessions(principal);
    return { data: { records, total: records.length } };
  }

  @Delete('sessions/others')
  @ApiData({
    type: 'object',
    required: ['revokedCount'],
    properties: { revokedCount: { type: 'integer' } },
  })
  async revokeOtherSessions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const count = await this.auth.revokeOtherOwnSessions(principal);
    return { data: { revokedCount: count } };
  }

  @Delete('sessions')
  @ApiData({
    type: 'object',
    required: ['revokedCount'],
    properties: { revokedCount: { type: 'integer' } },
  })
  async revokeAllSessions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const count = await this.auth.revokeAllOwnSessions(principal);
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
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.revokeOwnSession(principal, id);
    if (id === principal.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(this.isSecureCookie()),
      );
    }
    return { data: { revoked: true } };
  }
}
