import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SessionService } from '../../../core/auth/session.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { WorksheetInbox } from '../../worksheets/presentation/worksheet-inbox';
import { WorksheetWidgets } from '../../worksheets/presentation/worksheet-widgets';

/**
 * Work sheet widgets come from the real backend. The firm-wide key figures have no backend yet,
 * so that section is an empty state (no sample numbers).
 */
@Component({
  selector: 'app-dashboard-page',
  imports: [EmptyState, WorksheetInbox, WorksheetWidgets],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage {
  protected readonly showWorksheets = inject(SessionService).can('worksheet.view');
}
