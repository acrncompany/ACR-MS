import {
  ApplicationConfig,
  Injector,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { MAT_DIALOG_DEFAULT_OPTIONS } from '@angular/material/dialog';
import { MatIconRegistry } from '@angular/material/icon';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { AppConfigService } from '../../../src/app/core/config/app-config.service';
import { loadingInterceptor } from '../../../src/app/core/http/loading.interceptor';
import { DialogChrome } from '../../../src/app/core/layout/dialog-chrome';
import { ThemeService } from '../../../src/app/core/theme/theme.service';
import { routes } from './app.routes';
import { platformAuthInterceptor } from './core/auth/platform-auth.interceptor';
import { PlatformAuthService } from './core/auth/platform-auth.service';
import { authProviders } from './features/auth/auth.providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([loadingInterceptor, platformAuthInterceptor])),
    ...authProviders,
    { provide: MAT_DIALOG_DEFAULT_OPTIONS, useValue: { disableClose: true } },
    provideAppInitializer(async () => {
      const config = inject(AppConfigService);
      const injector = inject(Injector);
      inject(ThemeService);
      inject(DialogChrome).init();
      inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-rounded');
      await config.load();
      await injector.get(PlatformAuthService).restore();
    }),
  ],
};
