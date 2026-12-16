import { Provider } from '@angular/core';
import { ApiAuthRepository } from './data/api-auth.repository';
import { AuthRepository } from './domain/auth.repository';

export const authProviders: Provider[] = [
  // Authentication only exists against the backend.
  { provide: AuthRepository, useClass: ApiAuthRepository },
];
