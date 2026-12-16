import { Module } from '@nestjs/common';
import { PrismaUserRepository } from './data/prisma-user.repository.js';
import {
  FindActiveUserIdsUseCase,
  FindUserSummariesUseCase,
  GetUserSubtreeUseCase,
  ListActiveUsersInPositionsUseCase,
  ListActiveUsersUseCase,
  SetUserPasswordUseCase,
} from './domain/active-users.use-cases.js';
import { FindUserByUsernameUseCase } from './domain/find-user-by-username.use-case.js';
import { FindUserByIdUseCase } from './domain/find-user-by-id.use-case.js';
import {
  RecordLoginFailureUseCase,
  RecordLoginSuccessUseCase,
} from './domain/login-state.use-cases.js';
import { UserRepository } from './domain/user.repository.js';

@Module({
  providers: [
    { provide: UserRepository, useClass: PrismaUserRepository },
    FindUserByUsernameUseCase,
    FindUserByIdUseCase,
    RecordLoginFailureUseCase,
    RecordLoginSuccessUseCase,
    ListActiveUsersUseCase,
    FindActiveUserIdsUseCase,
    GetUserSubtreeUseCase,
    FindUserSummariesUseCase,
    ListActiveUsersInPositionsUseCase,
    SetUserPasswordUseCase,
  ],
  exports: [
    FindUserByUsernameUseCase,
    FindUserByIdUseCase,
    RecordLoginFailureUseCase,
    RecordLoginSuccessUseCase,
    ListActiveUsersUseCase,
    FindActiveUserIdsUseCase,
    GetUserSubtreeUseCase,
    FindUserSummariesUseCase,
    ListActiveUsersInPositionsUseCase,
    SetUserPasswordUseCase,
  ],
})
export class UserModule {}
