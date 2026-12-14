import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { FormActions } from '../../../shared/components/form-actions/form-actions';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { stageDef } from '../domain/workflow-engine';
import { emptySheet } from '../domain/worksheet.factory';
import { WorkSheet } from '../domain/worksheet.models';
import { WorksheetRepository } from '../domain/worksheet.repository';
import { WorksheetForm } from './worksheet-form';
import { WorksheetContext } from './worksheet.context';

/**
 * The page behind "New Work Sheet" (`/worksheets/new?clientId=...`). Nothing exists in the
 * database until Create is pressed; the server then issues the work number.
 */
@Component({
  selector: 'app-worksheet-create-page',
  imports: [FormActions, PageHeader, WorksheetForm],
  template: `
    <app-page-header title="New Worksheet">
      @if (clientLabel()) {
        <span center class="client-chip">{{ clientLabel() }}</span>
      }
      <app-form-actions
        cancelLink="/worksheets/list"
        formId="worksheet-form"
        saveLabel="Create"
        [saving]="busy()"
      />
    </app-page-header>
    @if (draft(); as d) {
      <form id="worksheet-form" (submit)="$event.preventDefault(); create()" novalidate>
        <app-worksheet-form
          [draft]="d"
          [sheet]="d"
          [editable]="editable()"
          [clients]="ctx.clients()"
          [agents]="ctx.agents()"
          [workTypes]="ctx.workTypes()"
          [workflow]="repo.workflow()"
          [locale]="ctx.locale.locale"
          [names]="names"
        />
      </form>
    }
  `,
  styles: `
    .client-chip {
      padding: 0.2rem 0.75rem;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
      border-radius: 999px;
    }
  `,
  host: { class: 'form-page' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorksheetCreatePage {
  /** Query parameter chosen in the "New Work Sheet" dialog. */
  readonly clientId = input('');

  protected readonly ctx = inject(WorksheetContext);
  protected readonly repo = inject(WorksheetRepository);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly draft = signal<WorkSheet | null>(null);
  protected readonly busy = signal(false);

  protected readonly editable = computed(
    () => new Set(stageDef(this.repo.workflow(), this.repo.workflow().firstStage)?.sections ?? []),
  );
  protected readonly clientLabel = computed(() => {
    const c = this.ctx.clients().find((x) => x.id === this.clientId());
    return c ? `${c.clientCode} - ${c.name} · ${c.organisationTypeLabel || 'Individual'}` : '';
  });
  protected readonly names = (id: string | null): string => this.repo.nameOf(id);

  constructor() {
    effect(() => {
      const clientId = this.clientId();
      const client = this.ctx.clients().find((c) => c.id === clientId);
      const actor = this.repo.actor();
      if (!clientId) {
        void this.router.navigateByUrl('/worksheets/list');
        return;
      }
      // Start once the client is known; later client-list refreshes never reset what was typed.
      if (!client || !actor || this.draft()?.clientId === clientId) return;
      const sheet = emptySheet(
        '',
        '',
        this.repo.workflow().firstStage,
        actor.id,
        '',
        this.repo.workflow().checklist,
      );
      sheet.clientId = client.id;
      sheet.mobile = client.directors[0]?.mobile ?? '';
      sheet.contacts = client.directors.map((p) => ({
        name: p.name,
        phone: p.mobile,
        email: p.email,
      }));
      this.draft.set(sheet);
    });
  }

  protected create(): void {
    const d = this.draft();
    if (!d || !d.clientId) return;
    if (!d.workIds.length) {
      this.snackBar.open('Choose at least one nature of work.', 'OK', { duration: 5000 });
      return;
    }
    this.busy.set(true);
    this.repo
      .create({
        clientId: d.clientId,
        receivedDate: d.receivedDate,
        assignDate: d.assignDate,
        targetDate: d.targetDate,
        agentId: d.agentId,
        mobile: d.mobile,
        others: d.others,
        contacts: d.contacts,
        workIds: d.workIds,
        requirements: d.requirements,
        pendingBills: d.pendingBills,
        documents: d.documents,
        returned: d.returned,
      })
      .subscribe({
        next: (sheet) => void this.router.navigate(['/worksheets', sheet.id]),
        error: (e: Error) => {
          this.busy.set(false);
          this.snackBar.open(e.message, 'OK', { duration: 5000 });
        },
      });
  }
}
