import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { AppConfigService } from '../../../core/config/app-config.service';
import { CodeFormatEntry, CodeFormatInput } from '../domain/code-format.models';
import { CodeFormatRepository } from '../domain/code-format.repository';

@Injectable()
export class ApiCodeFormatRepository extends CodeFormatRepository {
  private readonly http = inject(HttpClient);
  private readonly config = inject(AppConfigService);

  private get base(): string {
    return `${this.config.config.api.baseUrl}/code-formats`;
  }

  list(): Observable<CodeFormatEntry[]> {
    return this.http.get<CodeFormatEntry[]>(this.base);
  }

  save(key: string, input: CodeFormatInput): Observable<void> {
    return this.http.put(`${this.base}/${key}`, input).pipe(map(() => undefined));
  }

  reset(key: string): Observable<void> {
    return this.http.delete(`${this.base}/${key}`).pipe(map(() => undefined));
  }
}
