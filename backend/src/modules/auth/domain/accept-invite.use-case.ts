import { Injectable } from '@nestjs/common';
import {
  InspectInviteUseCase,
  RedeemInviteUseCase,
} from '../../tenant/domain/tenant-admin.use-cases.js';
import type { InviteSummary } from '../../tenant/domain/tenant-admin.types.js';
import { ClientContext } from './auth.types.js';
import { PasswordHasher } from './password-hasher.js';
import { assertStrongPassword } from './password-policy.js';

/** Public: who an owner invite is for (the accept page shows it). Tenant = the invite's. */
@Injectable()
export class InspectOwnerInviteUseCase {
  constructor(private readonly inspect: InspectInviteUseCase) {}

  execute(token: string): Promise<InviteSummary> {
    return this.inspect.execute(token);
  }
}

/**
 * Public: the tenant owner chooses a password with the one-time invite from the platform app.
 * The invite must be open (unused, unrevoked, unexpired); the password follows the normal policy.
 * The owner then signs in normally.
 */
@Injectable()
export class AcceptOwnerInviteUseCase {
  constructor(
    private readonly inspect: InspectInviteUseCase,
    private readonly redeem: RedeemInviteUseCase,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(token: string, password: string, client: ClientContext): Promise<void> {
    const invite = await this.inspect.execute(token);
    assertStrongPassword(password, {
      username: invite.username,
      email: invite.email,
      name: invite.name,
    });
    // The redeem re-checks the invite atomically (a parallel accept cannot use it twice).
    await this.redeem.execute(token, await this.hasher.hash(password), client.ip);
  }
}
