import { Routes } from '@angular/router';
import { ShellContext } from '../../../src/app/shared/components/app-shell/shell-context';
import {
  platformAuthGuard,
  platformGuestGuard,
  platformSignedInGuard,
} from './core/auth/platform-guards';
import { PlatformShellContext } from './core/layout/platform-shell-context';
import { auditProviders } from './features/audit/audit.providers';
import { tenantsProviders } from './features/tenants/tenants.providers';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [platformGuestGuard],
    loadComponent: () =>
      import('./features/auth/presentation/platform-login-page').then((m) => m.PlatformLoginPage),
  },
  {
    path: 'change-password',
    canActivate: [platformSignedInGuard],
    loadComponent: () =>
      import('./features/auth/presentation/platform-change-password-page').then(
        (m) => m.PlatformChangePasswordPage,
      ),
  },
  {
    path: '',
    canActivate: [platformAuthGuard],
    providers: [{ provide: ShellContext, useClass: PlatformShellContext }],
    loadComponent: () =>
      import('../../../src/app/shared/components/app-shell/app-shell').then((m) => m.AppShell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tenants' },
      {
        path: 'tenants',
        providers: tenantsProviders,
        loadChildren: () =>
          import('./features/tenants/tenants.routes').then((m) => m.TENANTS_ROUTES),
      },
      {
        path: 'audit',
        providers: [...auditProviders, ...tenantsProviders],
        loadComponent: () =>
          import('./features/audit/presentation/audit-page').then((m) => m.AuditPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
