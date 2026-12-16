import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { DateMask } from '../../utils/date-mask.directive';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { dateToIso, isoToDate, provideDayFirstDatepicker } from '../../utils/date-picker';

const FIELD_STYLES = `
  :host {
    display: block;
  }
  mat-form-field {
    width: 100%;
  }
`;

/**
 * The ONE text / date / phone / email / multi-line field for forms that are not built on a
 * reactive FormGroup (work sheets, dialogs). Bind with `[(value)]`. Its look comes from the
 * global form-field styles, so it matches every other form; never restyle it per page.
 */
@Component({
  selector: 'app-text-field',
  imports: [DateMask, MatDatepickerModule, MatFormFieldModule, MatIconModule, MatInputModule],
  providers: [provideDayFirstDatepicker()],
  template: `
    @if (type() === 'date') {
      <mat-form-field appearance="outline" subscriptSizing="dynamic" floatLabel="always">
        <mat-label>{{ label() }}</mat-label>
        <input
          matInput
          autocomplete="off"
          [matDatepicker]="picker"
          [value]="asDate()"
          [readonly]="readonly()"
          (dateChange)="value.set(toIso($event.value))"
        />
        <mat-datepicker-toggle matIconSuffix [for]="picker" [disabled]="readonly()">
          <mat-icon matDatepickerToggleIcon>event</mat-icon>
        </mat-datepicker-toggle>
        <mat-datepicker #picker />
      </mat-form-field>
    } @else {
      <mat-form-field
        appearance="outline"
        subscriptSizing="dynamic"
        [floatLabel]="locked() ? 'always' : 'auto'"
        [class.locked-field]="locked()"
      >
        <mat-label>{{ label() }}</mat-label>
        @if (type() === 'textarea') {
          <textarea
            matInput
            rows="2"
            autocomplete="off"
            [placeholder]="placeholder()"
            [value]="value()"
            [readonly]="readonly()"
            (input)="value.set(box.value)"
            #box
          ></textarea>
        } @else {
          <input
            matInput
            autocomplete="off"
            [type]="type()"
            [placeholder]="placeholder()"
            [value]="value()"
            [readonly]="readonly()"
            [attr.tabindex]="locked() ? -1 : null"
            [attr.inputmode]="type() === 'tel' ? 'tel' : null"
            (input)="value.set(field.value)"
            #field
          />
        }
      </mat-form-field>
    }
  `,
  styles: FIELD_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TextField {
  readonly label = input.required<string>();
  readonly type = input<'text' | 'date' | 'tel' | 'email' | 'textarea'>('text');
  readonly placeholder = input('');
  readonly readonly = input(false);
  /** A value the system issues: label always on the border, bold hint, "not allowed" cursor. */
  readonly locked = input(false);
  readonly value = model('');

  protected asDate(): Date | null {
    return isoToDate(this.value());
  }

  protected toIso(date: Date | null): string {
    return dateToIso(date);
  }
}

/** The ONE number / amount field for non-reactive forms. `prefix` is e.g. a currency symbol. */
@Component({
  selector: 'app-number-field',
  imports: [MatFormFieldModule, MatInputModule],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      @if (prefix()) {
        <span matTextPrefix>{{ prefix() }}&nbsp;</span>
      }
      <input
        matInput
        type="number"
        min="0"
        autocomplete="off"
        [placeholder]="placeholder()"
        [value]="value() ?? ''"
        [readonly]="readonly()"
        (input)="value.set(field.value === '' ? null : field.valueAsNumber)"
        #field
      />
    </mat-form-field>
  `,
  styles: FIELD_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NumberField {
  readonly label = input.required<string>();
  readonly prefix = input('');
  readonly placeholder = input('');
  readonly readonly = input(false);
  readonly value = model<number | null>(null);
}
