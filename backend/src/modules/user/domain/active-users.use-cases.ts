import { Injectable } from '@nestjs/common';
import { ActiveUser, UserSummary } from './user.entity.js';
import { UserRepository } from './user.repository.js';

@Injectable()
export class ListActiveUsersUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(): Promise<ActiveUser[]> {
    return this.users.listActive();
  }
}

@Injectable()
export class FindActiveUserIdsUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(ids: string[]): Promise<string[]> {
    return this.users.findActiveIds(ids);
  }
}

/** The user and everyone below them in the reporting lines (for hierarchy visibility). */
@Injectable()
export class GetUserSubtreeUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(userId: string): Promise<string[]> {
    return this.users.subtreeIds(userId);
  }
}

/** Names and positions of users (history, stamps, assignee names). */
@Injectable()
export class FindUserSummariesUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(ids: string[]): Promise<UserSummary[]> {
    return this.users.summaries([...new Set(ids)]);
  }
}

/** Active staff holding one of the given positions (assignment candidates). */
@Injectable()
export class ListActiveUsersInPositionsUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(positionCodes: string[]): Promise<UserSummary[]> {
    return this.users.listActiveInPositions(positionCodes);
  }
}

@Injectable()
export class SetUserPasswordUseCase {
  constructor(private readonly users: UserRepository) {}

  execute(userId: string, passwordHash: string, mustChange: boolean): Promise<void> {
    return this.users.setPassword(userId, passwordHash, mustChange);
  }
}
