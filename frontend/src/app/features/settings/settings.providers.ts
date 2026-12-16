import { Provider } from '@angular/core';
import { ApiCodeFormatRepository } from './data/api-code-format.repository';
import { CodeFormatRepository } from './domain/code-format.repository';

export const settingsProviders: Provider[] = [
  // Code formats only exist against the backend.
  { provide: CodeFormatRepository, useClass: ApiCodeFormatRepository },
];
