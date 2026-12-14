import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';
import { agentsProviders } from './agents.providers';

export const AGENTS_ROUTES: Routes = [
  {
    path: '',
    providers: agentsProviders,
    canActivate: [permissionGuard],
    data: { permission: 'clients.view' },
    loadComponent: () => import('./presentation/agents-page').then((m) => m.AgentsPage),
  },
];
