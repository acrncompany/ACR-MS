import { ChangeDetectionStrategy, Component } from '@angular/core';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';

/** Attendance has no backend yet: an empty state, never sample data. */
@Component({
  selector: 'app-attendance-page',
  imports: [EmptyState],
  template: `
    <app-empty-state
      icon="how_to_reg"
      title="Attendance is not available yet"
      message="Attendance records will appear here once attendance tracking is connected."
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AttendancePage {}

/** Leave has no backend yet: an empty state, never sample data. */
@Component({
  selector: 'app-leave-page',
  imports: [EmptyState],
  template: `
    <app-empty-state
      icon="beach_access"
      title="Leave requests are not available yet"
      message="Leave requests and approvals will appear here once leave management is connected."
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeavePage {}
