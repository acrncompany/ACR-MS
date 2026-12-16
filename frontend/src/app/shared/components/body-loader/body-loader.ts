import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { LoadingService } from '../../../core/http/loading.service';

const SHOW_DELAY_MS = 150; // quick calls never flash the loader
const MIN_VISIBLE_MS = 400; // once shown, stay long enough to look smooth
const FADE_MS = 200;

/** Green flipping square over the page body (never the sidebar or the top bar). */
@Component({
  selector: 'app-body-loader',
  template: `
    @if (mounted()) {
      <div class="veil" [class.veil--in]="visible()" role="status" aria-live="polite">
        <div class="square" aria-hidden="true"></div>
        <span class="sr-only">Loading</span>
      </div>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .veil {
      position: absolute;
      inset: 3.25rem 0 0 0; /* below the top bar */
      z-index: 5;
      display: grid;
      place-items: center;
      background: color-mix(in srgb, var(--mat-sys-surface) 70%, transparent);
      opacity: 0;
      transition: opacity ${FADE_MS}ms ease;
    }
    .veil--in {
      opacity: 1;
    }
    .square {
      width: 2.75rem;
      height: 2.75rem;
      border-radius: 6px;
      background: var(--loader-green);
      animation: flip 1.2s cubic-bezier(0.45, 0, 0.25, 1) infinite;
    }
    @keyframes flip {
      0% {
        transform: perspective(160px) rotateX(0) rotateY(0);
      }
      50% {
        transform: perspective(160px) rotateX(-180deg) rotateY(0);
      }
      100% {
        transform: perspective(160px) rotateX(-180deg) rotateY(-180deg);
      }
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    @media (prefers-reduced-motion: reduce) {
      .square {
        animation-duration: 2.4s;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BodyLoader {
  private readonly loading = inject(LoadingService);
  protected readonly mounted = signal(false);
  protected readonly visible = signal(false);
  private showTimer?: ReturnType<typeof setTimeout>;
  private hideTimer?: ReturnType<typeof setTimeout>;
  private shownAt = 0;

  constructor() {
    effect((onCleanup) => {
      const active = this.loading.active();
      untracked(() => (active ? this.onStart() : this.onStop()));
      onCleanup(() => undefined);
    });
  }

  private onStart(): void {
    clearTimeout(this.hideTimer);
    if (this.mounted()) {
      this.visible.set(true);
      return;
    }
    if (this.showTimer) return;
    this.showTimer = setTimeout(() => {
      this.showTimer = undefined;
      this.shownAt = Date.now();
      this.mounted.set(true);
      // Next frame, so the fade-in transition runs.
      requestAnimationFrame(() => this.visible.set(true));
    }, SHOW_DELAY_MS);
  }

  private onStop(): void {
    if (this.showTimer) {
      clearTimeout(this.showTimer);
      this.showTimer = undefined;
      return;
    }
    if (!this.mounted()) return;
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - this.shownAt));
    this.hideTimer = setTimeout(() => {
      this.visible.set(false);
      this.hideTimer = setTimeout(() => this.mounted.set(false), FADE_MS);
    }, wait);
  }
}
