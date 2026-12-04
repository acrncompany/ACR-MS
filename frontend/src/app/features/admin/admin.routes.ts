import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { permissionGuard } from '../../core/auth/auth.guard';
import { PASSWORD_MANAGER_PERMISSIONS } from './domain/password-manager';
import { adminProviders } from './admin.providers';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    providers: adminProviders,
    children: [
      {
        // "/admin" opens the first administration area this role may see.
        path: '',
        pathMatch: 'full',
        canActivate: [
          () => {
            const session = inject(SessionService);
            const first = [
              ['users', 'users.view'],
              ['roles', 'roles.view'],
              ['organization', 'organization.view'],
            ].find(([, permission]) => session.can(permission));
            return inject(Router).createUrlTree(['/admin', first?.[0] ?? 'organization']);
          },
        ],
        children: [],
      },
      {
        // Administration hub: Organization, Users and Roles share one horizontal bar.
        path: '',
        loadComponent: () =>
          import('./presentation/administration-page').then((m) => m.AdministrationPage),
        children: [
          {
            path: 'organization',
            canActivate: [permissionGuard],
            data: { permission: 'organization.view' },
            loadComponent: () =>
              import('./presentation/organization-page').then((m) => m.OrganizationPage),
          },
          {
            path: 'users',
            canActivate: [permissionGuard],
            data: { permission: 'users.view' },
            loadComponent: () => import('./presentation/users-page').then((m) => m.UsersPage),
          },
          {
            path: 'passwords',
            canActivate: [
              () =>
                PASSWORD_MANAGER_PERMISSIONS.some((p) => inject(SessionService).can(p)) ||
                inject(Router).createUrlTree(['/admin']),
            ],
            loadComponent: () =>
              import('./presentation/password-manager-page').then((m) => m.PasswordManagerPage),
          },
          {
            path: 'roles',
            canActivate: [permissionGuard],
            data: { permission: 'roles.view' },
            loadComponent: () => import('./presentation/roles-page').then((m) => m.RolesPage),
          },
        ],
      },
    ],
  },
];
