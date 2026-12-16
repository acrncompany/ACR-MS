import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * The one "nothing here (yet)" panel: an icon, a title and a short message. Used where a list or
 * section has no data, including parts of the app that have no backend yet (never fake data).
 * Pass icon names that are already in the subset font (see src/icons.css), or run `npm run icons`.
 */
@Component({
  selector: 'app-empty-state',
  imports: [MatIconModule],
  template: `
    <mat-icon class="empty-state__icon" aria-hidden="true">{{ icon() }}</mat-icon>
    <h2 class="empty-state__title">{{ title() }}</h2>
    @if (message()) {
      <p class="empty-state__message">{{ message() }}</p>
    }
    <ng-content />
  `,
  styleUrl: './empty-state.scss',
  host: { class: 'empty-state', role: 'status' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmptyState {
  readonly icon = input('info');
  readonly title = input.required<string>();
  readonly message = input<string>('');
}
