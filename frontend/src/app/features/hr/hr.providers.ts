import { Provider } from '@angular/core';
import { ApiPeopleDirectoryRepository } from './data/api-people-directory.repository';
import { PeopleDirectoryRepository } from './domain/people-directory.repository';

// Attendance and leave have no backend yet (their pages show an empty state).
export const hrProviders: Provider[] = [
  { provide: PeopleDirectoryRepository, useClass: ApiPeopleDirectoryRepository },
];
