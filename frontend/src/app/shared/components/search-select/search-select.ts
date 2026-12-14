import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatAutocompleteModule, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

export interface SearchSelectOption {
  value: string;
  /** Shown in the dropdown (and searched). */
  label: string;
  /** Shown inside the field once chosen; defaults to `label`. */
  shortLabel?: string;
}

/**
 * The ONE inline search + dropdown field (type to filter, pick from the list, clear with the X).
 * Use it everywhere a long list (clients, people, ...) is chosen from; never rebuild it per page.
 * Bind the chosen id with `[(value)]` ('' = nothing chosen). Needs no form control.
 */
@Component({
  selector: 'app-search-select',
  imports: [
    MatAutocompleteModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      <input
        matInput
        type="text"
        autocomplete="off"
        [placeholder]="placeholder()"
        [value]="text()"
        [readonly]="readonly()"
        [matAutocomplete]="auto"
        [matAutocompleteDisabled]="explicitSearch() && !listOpen()"
        (input)="onInput($any($event.target).value)"
        (keydown.enter)="$event.preventDefault(); search()"
      />
      <span matSuffix class="end">
        @if (loading()) {
          <mat-spinner class="spin" diameter="16" aria-label="Searching" />
        }
        @if (text() && !readonly()) {
          <button
            type="button"
            class="clear"
            [attr.aria-label]="'Clear ' + label().toLowerCase()"
            (click)="clear($event)"
          >
            <mat-icon>close</mat-icon>
          </button>
        }
        <button
          type="button"
          class="go"
          [attr.aria-label]="'Search ' + label().toLowerCase()"
          [disabled]="readonly()"
          (click)="search()"
        >
          <mat-icon>search</mat-icon>
        </button>
      </span>
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="pick($event.option.value)"
      >
        @for (o of filtered(); track o.value) {
          <mat-option [value]="o.value">{{ o.label }}</mat-option>
        } @empty {
          <mat-option disabled>{{ loading() ? 'Searching…' : emptyText() }}</mat-option>
        }
      </mat-autocomplete>
      @if (error()) {
        <mat-error>{{ error() }}</mat-error>
      }
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
    }
    mat-form-field {
      width: 100%;
      font-size: 0.8125rem;
      --mat-form-field-outlined-outline-color: var(--mat-sys-primary);
      --mat-form-field-outlined-hover-outline-color: var(--mat-sys-primary);
      --mat-form-field-outlined-focus-outline-color: var(--mat-sys-primary);
    }
    input {
      font-size: 0.8125rem;
    }
    /* Spinner, clear and search sit together, centred, at the right end. */
    .end {
      display: flex;
      align-items: center;
      height: var(--mat-form-field-container-height, 44px);
    }
    /* Solid green block at the right end, full height of the field. */
    .go {
      display: grid;
      place-items: center;
      width: var(--mat-form-field-container-height, 44px);
      height: var(--mat-form-field-container-height, 44px);
      margin-left: 6px;
      padding: 0;
      border: 0;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      cursor: pointer;
      transition: background 120ms;
    }
    .go:hover:not(:disabled),
    .go:focus-visible {
      background: color-mix(in srgb, var(--mat-sys-primary) 78%, #fff);
    }
    .spin {
      margin-right: 6px;
    }
    .go .mat-icon {
      width: 0.9rem;
      height: 0.9rem;
      font-size: 0.9rem;
    }
    .clear {
      display: grid;
      place-items: center;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
    }
    .clear .mat-icon {
      width: 1rem;
      height: 1rem;
      font-size: 1rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchSelect {
  readonly label = input.required<string>();
  readonly options = input.required<SearchSelectOption[]>();
  readonly placeholder = input('');
  readonly emptyText = input('No match');
  readonly error = input<string | null>(null);
  readonly readonly = input(false);
  /**
   * Button mode for big lists (clients): the list opens only when the user has typed at least
   * `minChars` letters AND pressed the search button (or Enter), never on focus or click.
   */
  readonly explicitSearch = input(false);
  readonly minChars = input(2);
  /** Empties the field again after each pick (the multi-select adds the pick as a chip). */
  readonly clearOnPick = input(false);
  /** Shows a small spinner in the field while the parent is fetching results. */
  readonly loading = input(false);
  /** false when the parent filters on the server and passes the results as `options`. */
  readonly localFilter = input(true);
  /** Emits the typed text when a search is requested (explicit mode), for server-side search. */
  readonly searchRequest = output<string>();
  /** Id of the chosen option; '' when nothing is chosen. */
  readonly value = model('');

  protected readonly text = signal('');
  protected readonly listOpen = signal(false);
  private readonly trigger = viewChild(MatAutocompleteTrigger);

  protected readonly filtered = computed(() => {
    const q = this.text().trim().toLowerCase();
    const all = this.options();
    if (!this.localFilter() || !q || this.labelOf(this.value()) === this.text()) return all;
    return all.filter((o) => o.label.toLowerCase().includes(q));
  });

  protected readonly display = (id: string | null): string => this.labelOf(id ?? '');

  constructor() {
    // Keep the text in step when the value (or the options, once loaded) change from outside.
    effect(() => {
      const label = this.labelOf(this.value());
      untracked(() => {
        if (this.value() || !this.text()) this.text.set(label);
      });
    });
  }

  /** Text shown in the field for a chosen id. */
  private labelOf(id: string): string {
    const o = id ? this.options().find((x) => x.value === id) : undefined;
    return o ? (o.shortLabel ?? o.label) : '';
  }

  protected onInput(text: string): void {
    this.text.set(text);
    this.value.set('');
    this.closeList();
  }

  protected pick(id: string): void {
    this.value.set(id);
    this.listOpen.set(false);
    if (this.clearOnPick()) {
      this.text.set('');
      this.value.set('');
      return;
    }
    this.text.set(this.labelOf(id));
  }

  /**
   * The X: empties the field and keeps the list shut. The click must not reach the form field,
   * whose container click focuses the input and would re-open the (now unfiltered) list.
   */
  protected clear(event: Event): void {
    event.stopPropagation();
    this.text.set('');
    this.value.set('');
    this.closeList();
  }

  /** Closes the list now; in explicit mode it stays shut until the next search. */
  private closeList(): void {
    this.listOpen.set(false);
    if (this.explicitSearch()) this.trigger()?.closePanel();
  }

  /** The search button: opens the list (explicit mode: only with enough letters). */
  protected search(): void {
    if (this.readonly()) return;
    if (this.explicitSearch()) {
      const q = this.text().trim();
      if (this.value() || q.length < this.minChars()) return;
      this.searchRequest.emit(q);
    }
    this.listOpen.set(true);
    // The trigger is re-enabled on the next change detection pass.
    setTimeout(() => this.trigger()?.openPanel());
  }
}
