import { DoCheck, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { MatFormField } from '@angular/material/form-field';

const SEGMENTS = ['DD', 'MM', 'YYYY'];

/**
 * Typing aid for date inputs (dd/MM/yyyy), put on every `matDatepicker` input automatically:
 * adds "/" after the day and month, limits the year to four digits, and shows the part of
 * "DD/MM/YYYY" that is not typed yet as a ghost placeholder (styled by `.date-mask-ghost`).
 * The ghost sits inside the field, so the label always floats above it (no dd/MM/yyyy hint needed).
 */
@Directive({
  // Attaches itself to every Material datepicker input, so no page can forget it.
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'input[matDatepicker]',
  host: { '(input)': 'onInput($event)', maxlength: '10', inputmode: 'numeric' },
})
export class DateMask implements DoCheck {
  private readonly input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private readonly ghost = document.createElement('span');
  private typed = document.createElement('span');
  private rest = document.createElement('span');
  private formatting = false;
  private shown: string | null = null;

  constructor() {
    const field = inject(MatFormField, { optional: true });
    if (field) field.floatLabel = 'always';
    this.ghost.className = 'date-mask-ghost';
    this.ghost.setAttribute('aria-hidden', 'true');
    this.ghost.append(this.typed, this.rest);
    // Only after render: before that the input is not yet inside the form field's infix.
    afterNextRender(() => {
      this.input.insertAdjacentElement('afterend', this.ghost);
      this.shown = null;
      this.refresh();
    });
  }

  ngDoCheck(): void {
    this.refresh();
  }

  protected onInput(event: Event): void {
    if (!this.formatting && event instanceof InputEvent) {
      const deleting = event.inputType.startsWith('delete');
      const digits = this.input.value.replace(/\D/g, '').slice(0, 8);
      let text = digits.slice(0, 2);
      if (digits.length > 2) text += '/' + digits.slice(2, 4);
      if (digits.length > 4) text += '/' + digits.slice(4);
      if (!deleting && (digits.length === 2 || digits.length === 4)) text += '/';
      if (text !== this.input.value) {
        this.input.value = text;
        // Let the datepicker re-read the formatted text.
        this.formatting = true;
        this.input.dispatchEvent(new Event('input', { bubbles: true }));
        this.formatting = false;
      }
    }
    this.refresh();
  }

  private refresh(): void {
    const value = this.input.value;
    if (value === this.shown) return;
    this.shown = value;
    // The typed part is invisible (it only reserves the width); the rest is the hint.
    this.typed.textContent = value;
    this.typed.style.visibility = 'hidden';
    // A segment's hint goes as soon as its first digit is typed; later segments stay.
    const parts = value.split('/');
    const next = parts[parts.length - 1] === '' ? parts.length - 1 : parts.length;
    const hint = SEGMENTS.slice(next).join('/');
    this.rest.textContent = hint && next > 0 && !value.endsWith('/') ? '/' + hint : hint;
  }
}
