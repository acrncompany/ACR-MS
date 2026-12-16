import { Routes } from '@angular/router';

export const TENANTS_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./presentation/tenants-page').then((m) => m.TenantsPage),
  },
  {
    path: 'new',
    loadComponent: () =>
      import('./presentation/tenant-create-page').then((m) => m.TenantCreatePage),
  },
  {
    path: ':id',
    loadComponent: () =>
      import('./presentation/tenant-detail-page').then((m) => m.TenantDetailPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      {
        path: 'overview',
        loadComponent: () =>
          import('./presentation/tenant-overview-page').then((m) => m.TenantOverviewPage),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./presentation/tenant-settings-page').then((m) => m.TenantSettingsPage),
      },
      {
        path: 'audit',
        loadComponent: () =>
          import('./presentation/tenant-audit-page').then((m) => m.TenantAuditPage),
      },
    ],
  },
];
