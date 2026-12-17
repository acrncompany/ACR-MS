import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppConfig } from '../../../core/config/app-config.js';
import { UnauthorizedError } from '../../../core/errors/app-error.js';
import { PLATFORM_API_BASE } from '../../../core/http/platform-route.js';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import {
  describePasswordPolicy,
  type PasswordPolicyInfo,
} from '../../auth/domain/password-policy.js';
import { AuthThrottle } from '../../auth/presentation/auth-http.js';
import { CsrfGuard } from '../../auth/presentation/guards.js';
import {
  PlatformChangePasswordUseCase,
  PlatformLoginUseCase,
  PlatformLogoutUseCase,
  PlatformMeUseCase,
  PlatformRefreshUseCase,
} from '../domain/platform-auth.use-cases.js';
import type { PlatformIdentity } from '../domain/platform.contracts.js';
import {
  AllowWhilePlatformPasswordChange,
  CurrentPlatformUser,
  PlatformPublic,
  PlatformRefreshCookie,
  PlatformRoute,
  platformClient,
} from './platform-http.js';
import {
  platformChangePasswordSchema,
  platformLoginSchema,
  type PlatformChangePasswordDto,
  type PlatformLoginDto,
} from './platform.dto.js';

interface AccessTokenBody {
  accessToken: string;
  expiresIn: number;
}

type PlatformUserBody = {
  id: string;
  name: string;
  username: string;
  email: string | null;
  mustChangePassword: boolean;
};

/** Platform sign-in. The refresh token travels only in the httpOnly platform cookie. */
@PlatformRoute()
@Controller({ path: `${PLATFORM_API_BASE}/auth`, version: VERSION_NEUTRAL })
export class PlatformAuthController {
  private readonly cookie: PlatformRefreshCookie;

  constructor(
    private readonly login: PlatformLoginUseCase,
    private readonly refresh: PlatformRefreshUseCase,
    private readonly logout: PlatformLogoutUseCase,
    private readonly changePassword: PlatformChangePasswordUseCase,
    private readonly me: PlatformMeUseCase,
    config: AppConfig,
  ) {
    this.cookie = new PlatformRefreshCookie(config);
  }

  @PlatformPublic()
  @AuthThrottle('login')
  @Post('login')
  @HttpCode(200)
  async signIn(
    @Body(new ZodValidationPipe(platformLoginSchema)) body: PlatformLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenBody & { user: PlatformUserBody }> {
    const result = await this.login.execute({ ...body, client: platformClient(req) });
    this.cookie.set(res, result.refreshToken, result.refreshExpiresAt);
    return { accessToken: result.accessToken, expiresIn: result.expiresIn, user: result.user };
  }

  @PlatformPublic()
  @AuthThrottle('refresh')
  @UseGuards(CsrfGuard)
  @Post('refresh')
  @HttpCode(200)
  async refreshSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenBody> {
    try {
      const result = await this.refresh.execute(this.cookie.read(req), platformClient(req));
      this.cookie.set(res, result.refreshToken, result.refreshExpiresAt);
      return { accessToken: result.accessToken, expiresIn: result.expiresIn };
    } catch (error) {
      if (error instanceof UnauthorizedError) this.cookie.clear(res);
      throw error;
    }
  }

  @PlatformPublic()
  @AuthThrottle('refresh')
  @UseGuards(CsrfGuard)
  @Post('logout')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.logout.execute(this.cookie.read(req), platformClient(req));
    this.cookie.clear(res);
  }

  @AllowWhilePlatformPasswordChange()
  @AuthThrottle('login')
  @Post('change-password')
  @HttpCode(204)
  async changeOwnPassword(
    @Body(new ZodValidationPipe(platformChangePasswordSchema)) body: PlatformChangePasswordDto,
    @CurrentPlatformUser() auth: PlatformIdentity,
    @Req() req: Request,
  ): Promise<void> {
    await this.changePassword.execute(auth, body, platformClient(req));
  }

  /** Public: the active password policy (PASSWORD_POLICY, shared with the tenant app). */
  @PlatformPublic()
  @Get('password-policy')
  passwordPolicy(): PasswordPolicyInfo {
    return describePasswordPolicy();
  }

  @AllowWhilePlatformPasswordChange()
  @Get('me')
  profile(@CurrentPlatformUser() auth: PlatformIdentity): Promise<PlatformUserBody> {
    return this.me.execute(auth);
  }
}
