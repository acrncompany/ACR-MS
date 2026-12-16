import { Injectable } from '@nestjs/common';
import { UserEntity } from './user.entity.js';
import { UserRepository } from './user.repository.js';
import { normalizeUsername } from './username.js';

/** Public entry point other modules (e.g. auth) use instead of touching user tables. */
@Injectable()
export class FindUserByUsernameUseCase {
  constructor(private readonly users: UserRepository) {}

  /** Current tenant context; case-insensitive (usernames are stored lower case). */
  execute(username: string): Promise<UserEntity | null> {
    return this.users.findByUsername(normalizeUsername(username));
  }
}
