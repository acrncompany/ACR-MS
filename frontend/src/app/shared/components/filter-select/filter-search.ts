import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * Compact search box that matches the filter pills. Typing does not filter: the search runs when
 * the user presses Enter or clicks the search button. Emptying the box clears the search at once.
 */
@Component({
  selector: 'app-filter-search',
  imports: [MatIconModule],
  template: `
    <label class="filter-pill filter-pill--search">
      <input
        type="search"
        [placeholder]="placeholder()"
        [attr.aria-label]="placeholder()"
        [value]="value()"
        (input)="onInput(box.value)"
        (keydown.enter)="apply(box.value)"
        #box
      />
      <button type="button" class="filter-pill__go" aria-label="Search" (click)="apply(box.value)">
        <mat-icon>search</mat-icon>
      </button>
    </label>
  `,
  styles: `
    :host {
      display: inline-block;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilterSearch {
  readonly placeholder = input('Search');
  readonly value = model('');

  protected onInput(text: string): void {
    if (!text.trim() && this.value()) this.value.set('');
  }

  protected apply(text: string): void {
    this.value.set(text.trim());
  }
}
