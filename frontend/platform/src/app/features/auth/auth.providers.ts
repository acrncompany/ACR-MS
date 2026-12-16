import { Provider } from '@angular/core';
import { ApiPlatformAuthRepository } from './data/api-platform-auth.repository';
import { PlatformAuthRepository } from './domain/platform-auth.repository';

export const authProviders: Provider[] = [
  { provide: PlatformAuthRepository, useClass: ApiPlatformAuthRepository },
];
