import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';
import { settingsProviders } from './settings.providers';

export const SETTINGS_ROUTES: Routes = [
  {
    path: '',
    providers: settingsProviders,
    canActivate: [permissionGuard],
    data: { permission: 'settings.view' },
    loadComponent: () => import('./presentation/code-formats-page').then((m) => m.CodeFormatsPage),
  },
];
