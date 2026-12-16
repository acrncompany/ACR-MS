import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { SearchSelect, SearchSelectOption } from './search-select';

/**
 * The ONE "pick one or more" field: the shared inline search (`app-search-select`) to add an
 * item, and the chosen items as removable chips beside it (wrapping when they do not fit), in
 * the order they were picked. Give it a full row (`span-3`) so the chips have room. Bind the
 * chosen ids with `[(values)]`. Never rebuild it per page.
 */
@Component({
  selector: 'app-search-multi-select',
  imports: [MatChipsModule, MatIconModule, SearchSelect],
  template: `
    <app-search-select
      [label]="label()"
      [placeholder]="placeholder()"
      [emptyText]="emptyText()"
      [error]="error()"
      [readonly]="readonly()"
      [explicitSearch]="explicitSearch()"
      [minChars]="minChars()"
      [options]="available()"
      [clearOnPick]="true"
      (valueChange)="add($event)"
    />
    @if (chosen().length) {
      <mat-chip-set class="chosen" [attr.aria-label]="label()">
        @for (o of chosen(); track o.value) {
          <mat-chip [removable]="!readonly()" (removed)="remove(o.value)">
            {{ o.shortLabel ?? o.label }}
            @if (!readonly()) {
              <button matChipRemove type="button" [attr.aria-label]="'Remove ' + o.label">
                <mat-icon>close</mat-icon>
              </button>
            }
          </mat-chip>
        }
      </mat-chip-set>
    }
  `,
  styles: `
    /* The field keeps a normal field width; the chosen chips sit on the same line to its right
       and wrap to the next line only when they do not fit. */
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      column-gap: 0.75rem;
      row-gap: 0.35rem;
    }
    app-search-select {
      flex: 0 1 18rem;
      min-width: 12rem;
    }
    .chosen {
      display: flex;
      flex: 1 1 12rem;
      align-items: center;
      min-width: 0;
      min-height: var(--mat-form-field-container-height, 44px);
      /* Chosen items stand out in the brand colour, with square corners. */
      --mat-chip-container-shape-radius: 0;
      --mat-chip-elevated-container-color: var(--mat-sys-primary-container);
      --mat-chip-label-text-color: var(--mat-sys-on-primary-container);
      --mat-chip-with-trailing-icon-trailing-icon-color: var(--mat-sys-on-primary-container);
      --mat-chip-outline-color: var(--mat-sys-primary);
      --mat-chip-outline-width: 1px;
    }
    .chosen .mat-mdc-chip {
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchMultiSelect {
  readonly label = input.required<string>();
  readonly options = input.required<SearchSelectOption[]>();
  readonly placeholder = input('');
  readonly emptyText = input('No match');
  readonly error = input<string | null>(null);
  readonly readonly = input(false);
  /** See `app-search-select`: the list opens only after `minChars` letters and the button. */
  readonly explicitSearch = input(false);
  readonly minChars = input(2);
  /** Ids of the chosen options, in the order they were picked. */
  readonly values = model<string[]>([]);

  /** What can still be added (a choice is never offered twice). */
  protected readonly available = computed(() => {
    const chosen = new Set(this.values());
    return this.options().filter((o) => !chosen.has(o.value));
  });

  protected readonly chosen = computed(() => {
    const byId = new Map(this.options().map((o) => [o.value, o]));
    return this.values().map((id) => byId.get(id) ?? { value: id, label: '…' });
  });

  protected add(id: string): void {
    if (id && !this.values().includes(id)) this.values.set([...this.values(), id]);
  }

  protected remove(id: string): void {
    this.values.set(this.values().filter((v) => v !== id));
  }
}
