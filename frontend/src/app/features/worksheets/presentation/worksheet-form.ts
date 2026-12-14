import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import {
  SearchSelect,
  SearchSelectOption,
} from '../../../shared/components/search-select/search-select';
import { SearchMultiSelect } from '../../../shared/components/search-select/search-multi-select';
import { formatDateTime } from '../../../shared/utils/date';
import { AgentOption } from '../../agents/domain/agent.models';
import { Client, clientAddressLine } from '../../clients/domain/client.models';
import { Stamp, WorkSheet, WorkType } from '../domain/worksheet.models';
import { SectionKey, WorkflowConfig } from '../domain/workflow.models';
import { NumberField, TextField } from '../../../shared/components/form-field/form-field';

/**
 * All sections of the sheet as cards. `draft` is the working copy the form edits; `sheet` is
 * the stored version (assignment, stamps and approval always show the stored values). Only the
 * sections in `editable` accept input; the rest are read-only.
 */
@Component({
  selector: 'app-worksheet-form',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatIconModule,
    SearchSelect,
    SearchMultiSelect,
    NumberField,
    TextField,
  ],
  templateUrl: './worksheet-form.html',
  styleUrl: './worksheet-form.scss',
  host: { class: 'form' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorksheetForm {
  readonly draft = input.required<WorkSheet>();
  readonly sheet = input.required<WorkSheet>();
  readonly editable = input.required<Set<SectionKey>>();
  readonly clients = input.required<Client[]>();
  readonly agents = input.required<AgentOption[]>();
  readonly workTypes = input.required<WorkType[]>();
  readonly workflow = input.required<WorkflowConfig>();
  readonly locale = input.required<string>();
  readonly names = input.required<(id: string | null) => string>();

  protected readonly agentOptions = computed<SearchSelectOption[]>(() =>
    this.agents().map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, shortLabel: a.name })),
  );
  protected readonly typeOptions = computed<SearchSelectOption[]>(() =>
    this.workTypes().map((t) => ({ value: t.key, label: t.label })),
  );
  protected readonly addressLine = clientAddressLine;

  protected readonly client = computed(() =>
    this.clients().find((c) => c.id === this.draft().clientId),
  );
  protected readonly deliveryModes = computed(() =>
    this.options(this.workflow().lists.deliveryModes),
  );
  protected readonly paymentModes = computed(() =>
    this.options(this.workflow().lists.paymentModes),
  );
  protected readonly verifyModes = computed(() => this.options(this.workflow().lists.verifyModes));
  protected readonly yesNo: SearchSelectOption[] = [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ];
  protected readonly taxKinds: SearchSelectOption[] = [
    { value: 'payable', label: 'Tax payable' },
    { value: 'refund', label: 'Refund' },
  ];

  protected ro(section: SectionKey): boolean {
    return !this.editable().has(section);
  }

  protected active(section: SectionKey): boolean {
    return this.editable().has(section);
  }

  private options(values: string[]): SearchSelectOption[] {
    return values.map((v) => ({ value: v, label: v }));
  }

  protected stamp(stamp: Stamp | null): string {
    return stamp
      ? `${stamp.name} · ${stamp.role} · ${formatDateTime(stamp.at, this.locale())}`
      : '';
  }

  protected decisionTone(decision: string): string {
    return decision === 'OK' ? 'ok' : decision === 'Rework' ? 'warn' : 'bad';
  }

  // ---- list editing (the draft is a plain mutable copy; the card re-renders on events)
  protected addDocument(): void {
    this.draft().documents.push({ name: '', receivedOn: '' });
  }
  protected addReturned(): void {
    this.draft().returned.push({ name: '', returnedOn: '' });
  }
  protected addFolder(): void {
    this.draft().completion.folderLocations.push('');
  }
  protected remove(list: unknown[], index: number): void {
    list.splice(index, 1);
  }
  protected setLocation(index: number, value: string): void {
    this.draft().completion.folderLocations[index] = value;
  }
}
