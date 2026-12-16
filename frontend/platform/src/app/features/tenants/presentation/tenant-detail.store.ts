import { Injectable, inject, signal } from '@angular/core';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { TenantDetail } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';

/** The tenant open in the detail hub, shared by its tabs (overview, settings, audit). */
@Injectable()
export class TenantDetailStore {
  private readonly repo = inject(TenantsRepository);
  readonly detail = signal<TenantDetail | null>(null);
  readonly error = signal<string | null>(null);
  private id = '';

  load(id: string): void {
    this.id = id;
    this.error.set(null);
    this.repo.detail(id).subscribe({
      next: (detail) => this.detail.set(detail),
      error: (e: unknown) => this.error.set(toApiError(e).message),
    });
  }

  reload(): void {
    if (this.id) this.load(this.id);
  }

  set(detail: TenantDetail): void {
    this.detail.set(detail);
  }
}
