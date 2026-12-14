import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HubShell, HubTab } from '../../../shared/components/hub-shell/hub-shell';

/** People hub: each item is a child route (bar and look: `HubShell`). */
@Component({
  selector: 'app-people-hub-page',
  imports: [HubShell],
  template: `<app-hub-shell label="People" [tabs]="tabs" />`,
  styles: `
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeopleHubPage {
  protected readonly tabs: HubTab[] = [
    {
      label: 'Employees',
      route: '/hr/people',
      exact: true,
      alsoUnder: ['/hr/people/employees'],
    },
    { label: 'CA', route: '/hr/people/ca' },
    { label: 'CMA', route: '/hr/people/cma' },
    { label: 'Designations', route: '/hr/people/designations' },
    { label: 'Departments', route: '/hr/people/departments' },
  ];
}
