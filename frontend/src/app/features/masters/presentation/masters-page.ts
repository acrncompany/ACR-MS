import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HubShell, HubTab } from '../../../shared/components/hub-shell/hub-shell';

/** Masters hub: each master data set is a child route (bar and look: `HubShell`). */
@Component({
  selector: 'app-masters-page',
  imports: [HubShell],
  template: `<app-hub-shell label="Masters" [tabs]="tabs" />`,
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
export class MastersPage {
  protected readonly tabs: HubTab[] = [
    { label: 'Clients', route: 'clients' },
    { label: 'Agents', route: 'agents' },
    { label: 'Works', route: 'works' },
    { label: 'Organisations', route: 'organisations' },
  ];
}
