import { Provider } from '@angular/core';
import { provideRepository } from '../../core/config/repository-provider';
import { ApiCodeFormatRepository } from './data/api-code-format.repository';
import { CodeFormatRepository } from './domain/code-format.repository';

export const settingsProviders: Provider[] = [
  // Code formats only exist against the backend (no mock).
  provideRepository(CodeFormatRepository, 'codeFormats', null, ApiCodeFormatRepository),
];
