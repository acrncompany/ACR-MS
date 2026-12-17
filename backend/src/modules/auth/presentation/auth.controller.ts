import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppConfig } from '../../../core/config/app-config.js';
import { UnauthorizedError } from '../../../core/errors/app-error.js';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type { InviteSummary } from '../../tenant/domain/tenant-admin.types.js';
import {
  AcceptOwnerInviteUseCase,
  InspectOwnerInviteUseCase,
} from '../domain/accept-invite.use-case.js';
import type { AuthIdentity } from '../domain/auth.types.js';
import { LoginUseCase } from '../domain/login.use-case.js';
import { LogoutAllUseCase, LogoutUseCase } from '../domain/logout.use-cases.js';
import { MeResult, MeUseCase } from '../domain/me.use-case.js';
import { describePasswordPolicy, type PasswordPolicyInfo } from '../domain/password-policy.js';
import { ChangePasswordUseCase, ConfirmOwnPasswordUseCase } from '../domain/password-use-cases.js';
import { RefreshUseCase } from '../domain/refresh.use-case.js';
import {
  AllowWhilePasswordChangeRequired,
  AuthThrottle,
  CurrentAuth,
  Public,
  RefreshCookie,
  clientContext,
} from './auth-http.js';
import {
  changePasswordSchema,
  confirmPasswordSchema,
  type ChangePasswordDto,
  type ConfirmPasswordDto,
} from './change-password.dto.js';
import {
  acceptInviteSchema,
  inspectInviteSchema,
  type AcceptInviteDto,
  type InspectInviteDto,
} from './accept-invite.dto.js';
import { CsrfGuard } from './guards.js';
import { loginSchema, type LoginDto } from './login.dto.js';

interface AccessTokenBody {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

@Controller('auth')
export class AuthController {
  private readonly cookie: RefreshCookie;

  constructor(
    private readonly login: LoginUseCase,
    private readonly refresh: RefreshUseCase,
    private readonly logout: LogoutUseCase,
    private readonly logoutAll: LogoutAllUseCase,
    private readonly me: MeUseCase,
    private readonly changePassword: ChangePasswordUseCase,
    private readonly confirmPassword: ConfirmOwnPasswordUseCase,
    private readonly inspectInvite: InspectOwnerInviteUseCase,
    private readonly acceptInvite: AcceptOwnerInviteUseCase,
    config: AppConfig,
  ) {
    this.cookie = new RefreshCookie(config);
  }

  @Public()
  @AuthThrottle('signIn')
  @Post('login')
  @HttpCode(200)
  async signIn(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<
    AccessTokenBody & {
      user: {
        id: string;
        name: string;
        username: string;
        email: string | null;
        mustChangePassword: boolean;
      };
    }
  > {
    const result = await this.login.execute({ ...body, client: clientContext(req) });
    this.cookie.set(res, result.refreshToken, result.refreshExpiresAt);
    return { accessToken: result.accessToken, expiresIn: result.expiresIn, user: result.user };
  }

  @Public()
  @AuthThrottle('refresh')
  @UseGuards(CsrfGuard)
  @Post('refresh')
  @HttpCode(200)
  async refreshSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenBody> {
    try {
      const result = await this.refresh.execute(this.cookie.read(req), clientContext(req));
      this.cookie.set(res, result.refreshToken, result.refreshExpiresAt);
      return { accessToken: result.accessToken, expiresIn: result.expiresIn };
    } catch (error) {
      // A refresh token that failed is useless; do not keep sending it.
      if (error instanceof UnauthorizedError) this.cookie.clear(res);
      throw error;
    }
  }

  @Public()
  @AuthThrottle('refresh')
  @UseGuards(CsrfGuard)
  @Post('logout')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.logout.execute(this.cookie.read(req), clientContext(req));
    this.cookie.clear(res);
  }

  @Public()
  @AuthThrottle('refresh')
  @UseGuards(CsrfGuard)
  @Post('logout-all')
  @HttpCode(204)
  async signOutEverywhere(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.logoutAll.execute(this.cookie.read(req), clientContext(req));
    this.cookie.clear(res);
  }

  @AllowWhilePasswordChangeRequired()
  @AuthThrottle('login')
  @Post('change-password')
  @HttpCode(204)
  async changeOwnPassword(
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordDto,
    @CurrentAuth() auth: AuthIdentity,
    @Req() req: Request,
  ): Promise<void> {
    await this.changePassword.execute(auth, body, clientContext(req));
  }

  /** Re-authentication only (unlocks the Password Manager page); changes nothing. */
  @AuthThrottle('login')
  @Post('verify-password')
  @HttpCode(204)
  async verifyOwnPassword(
    @Body(new ZodValidationPipe(confirmPasswordSchema)) body: ConfirmPasswordDto,
    @CurrentAuth() auth: AuthIdentity,
    @Req() req: Request,
  ): Promise<void> {
    await this.confirmPassword.execute(auth, body.password, clientContext(req));
  }

  /** Public: the owner invite behind a link (the token is sent in the body, never the URL). */
  @Public()
  @AuthThrottle('login')
  @UseGuards(CsrfGuard)
  @Post('invite/inspect')
  @HttpCode(200)
  inspectOwnerInvite(
    @Body(new ZodValidationPipe(inspectInviteSchema)) body: InspectInviteDto,
  ): Promise<InviteSummary> {
    return this.inspectInvite.execute(body.token);
  }

  /** Public: the tenant owner sets a password with the one-time invite. */
  @Public()
  @AuthThrottle('login')
  @UseGuards(CsrfGuard)
  @Post('invite/accept')
  @HttpCode(204)
  async acceptOwnerInvite(
    @Body(new ZodValidationPipe(acceptInviteSchema)) body: AcceptInviteDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.acceptInvite.execute(body.token, body.password, clientContext(req));
  }

  /** Public: the active password policy (PASSWORD_POLICY), so the forms show the right rules. */
  @Public()
  @Get('password-policy')
  passwordPolicy(): PasswordPolicyInfo {
    return describePasswordPolicy();
  }

  @AllowWhilePasswordChangeRequired()
  @Get('me')
  profile(@CurrentAuth() auth: AuthIdentity): Promise<MeResult> {
    return this.me.execute(auth);
  }
}
