import { Provider } from '@angular/core';
import { ShellContext } from '../../shared/components/app-shell/shell-context';
import { TenantShellContext } from './tenant-shell-context';

/** The signed-in shell: the shared `app-shell` driven by the tenant app's context. */
export const shellProviders: Provider[] = [{ provide: ShellContext, useClass: TenantShellContext }];
