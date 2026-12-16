import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

/**
 * The centred card of every stand-alone account page (choose a password, accept an invite):
 * heading, a short subtitle and the projected form. The ONE place for their layout, form spacing,
 * error text and action row. Put the subtitle in an element with `authSubtitle`, actions in a
 * `.auth-card__actions` row and an error in `.auth-card__error`.
 */
@Component({
  selector: 'app-auth-card',
  imports: [MatCardModule],
  template: `
    <main class="auth-card">
      <mat-card appearance="outlined" class="auth-card__card">
        <h1 class="auth-card__title">{{ heading() }}</h1>
        <div class="auth-card__sub"><ng-content select="[authSubtitle]" /></div>
        <ng-content />
      </mat-card>
    </main>
  `,
  styles: `
    .auth-card {
      display: grid;
      place-items: center;
      min-height: 100dvh;
      padding: 1.25rem;
      background: var(--mat-sys-surface-container-lowest);
    }
    .auth-card__card {
      width: min(28rem, 100%);
      padding: 1.5rem;
    }
    .auth-card__title {
      margin: 0 0 0.25rem;
      font: var(--mat-sys-headline-small);
    }
    .auth-card__sub {
      margin: 0 0 1rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .auth-card form {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .auth-card__error {
      margin: 0;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-medium);
    }
    .auth-card__actions {
      display: flex;
      justify-content: space-between;
      margin-top: 0.75rem;
    }
  `,
  // Styles the projected form too, so they cannot be view-encapsulated.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCard {
  readonly heading = input.required<string>();
}
