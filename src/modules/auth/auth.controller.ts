import { schemaPipe } from '../../common/schema-validation.pipe.js';
import type { Pagination } from '../../common/pagination.js';
import {
  loginSchema,
  type LoginInput,
  authenticatorSchema,
  type AuthenticatorInput,
  recoveryCodeSchema,
  type RecoveryCodeInput,
  recoverAccountSchema,
  type RecoverAccountInput,
  changePasswordSchema,
  type ChangePasswordInput,
  profileSchema,
  type ProfileInput,
  activitySchema,
} from './auth.schemas.js';
import { ApiPagination, ApiData } from '../../openapi/admin-response.js';
import { AppErrorResponseDto } from '../../openapi/error.dto.js';
import { OwnSessionDto } from '../sessions/sessions.dto.js';
import {
  VerifyPasswordDto,
  VerifiedPasswordDto,
  ChangePasswordDto,
  UpdateProfileDto,
  FactorStatusDto,
  AuthenticatorChangeDto,
  FactorResultDto,
  RecoveryCodeRequestDto,
  RecoverAccountDto,
  LoginRequestDto,
  LogoutEnvelopeDto,
  NullableSessionEnvelopeDto,
  SessionEnvelopeDto,
  SessionPayloadDto,
} from './auth.dto.js';
import { AuditLogDto } from '../audit/audit.dto.js';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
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
import { getConfigToken } from '@nestjs/config';
import type { Response } from 'express';
import { readOperationId } from '../../common/complete-write.js';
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
import { AccountSecurityService } from '../identity/account-security.service.js';
import { AuthSessionService } from '../identity/auth-session.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from '../identity/identity.types.js';

const revokedCountSchema = {
  type: 'object',
  required: ['revokedCount'],
  properties: { revokedCount: { type: 'integer' } },
};

@ApiTags('auth')
@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AccountSecurityService)
    private readonly accountSecurity: AccountSecurityService,
    @Inject(AuthSessionService) private readonly auth: AuthSessionService,
    @Inject(getConfigToken('http'))
    private readonly http: HttpConfiguration['http'],
  ) {}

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
    @Body(schemaPipe(loginSchema)) input: LoginInput,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionEnvelopeDto> {
    const { payload, created } = await this.auth.login({
      ...input,
      userAgent:
        typeof request.headers['user-agent'] === 'string'
          ? request.headers['user-agent']
          : '',
      ipAddress: request.ip ?? '',
    });
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(created.rawToken, {
        secure: this.http.cookieSecure,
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
    @Body(schemaPipe(authenticatorSchema)) input: AuthenticatorInput,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Req() request: AuthenticatedRequest,
  ) {
    const { password, otpCode, action, secret } = input;
    return {
      data: await this.accountSecurity.change(
        principal,
        password,
        otpCode,
        action === 'disable' ? { kind: 'disable' } : { kind: 'enable', secret },
        {
          ipAddress: request.ip ?? '',
          userAgent: request.get('user-agent') ?? '',
        },
      ),
    };
  }

  @Header('Cache-Control', 'no-store')
  @Post('recovery-code')
  @HttpCode(200)
  @ApiBody({ type: RecoveryCodeRequestDto })
  @ApiData(FactorResultDto)
  async recoveryCode(
    @Body(schemaPipe(recoveryCodeSchema)) input: RecoveryCodeInput,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Req() request: AuthenticatedRequest,
  ) {
    const { password, otpCode } = input;
    return {
      data: await this.accountSecurity.change(
        principal,
        password,
        otpCode,
        { kind: 'recovery' },
        {
          ipAddress: request.ip ?? '',
          userAgent: request.get('user-agent') ?? '',
        },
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
  async recover(
    @Body(schemaPipe(recoverAccountSchema)) input: RecoverAccountInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.accountSecurity.recover(
        input.username,
        input.recoveryCode,
        input.newPassword,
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
      formatClearedSessionCookie(this.http.cookieSecure),
    );
    return { data: { revoked: true } };
  }

  @AllowMustChangePassword()
  @Post('change-password')
  @HttpCode(200)
  @ApiData(SessionPayloadDto)
  @ApiBody({ type: ChangePasswordDto })
  async changePassword(
    @Body(schemaPipe(changePasswordSchema)) input: ChangePasswordInput,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.changeOwnPassword(principal, input);
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(result.rawToken, {
        secure: this.http.cookieSecure,
        maxAgeSeconds: result.cookieMaxAgeSeconds,
      }),
    );
    return { data: result.payload };
  }

  @Patch('profile')
  @ApiData(SessionPayloadDto)
  @ApiBody({ type: UpdateProfileDto })
  async updateProfile(
    @Body(schemaPipe(profileSchema)) input: ProfileInput,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return { data: await this.auth.updateOwnProfile(principal, input) };
  }

  @Get('activity')
  @ApiData(AuditLogDto, 200, 'page')
  @ApiPagination()
  async listOwnActivity(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(activitySchema)) query: Pagination,
  ) {
    return { data: await this.auth.listOwnActivity(principal, query) };
  }

  @Get('sessions')
  @ApiData(OwnSessionDto, 200, 'page')
  async listSessions(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const records = await this.auth.listOwnSessions(principal);
    return { data: { records, total: records.length } };
  }

  @Delete('sessions/others')
  @ApiData(revokedCountSchema)
  async revokeOtherSessions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const count = await this.auth.revokeOtherOwnSessions(principal);
    return { data: { revokedCount: count } };
  }

  @Delete('sessions')
  @ApiData(revokedCountSchema)
  async revokeAllSessions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const count = await this.auth.revokeAllOwnSessions(principal);
    response.setHeader(
      'Set-Cookie',
      formatClearedSessionCookie(this.http.cookieSecure),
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
        formatClearedSessionCookie(this.http.cookieSecure),
      );
    }
    return { data: { revoked: true } };
  }
}
