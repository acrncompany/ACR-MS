import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { AppConfigService } from '../../../core/config/app-config.service';
import { Page, PageQuery } from '../../../core/http/page';
import { Agent, AgentInput, AgentOption } from '../domain/agent.models';
import { AgentRepository } from '../domain/agent.repository';

@Injectable()
export class ApiAgentRepository extends AgentRepository {
  private readonly http = inject(HttpClient);
  private readonly config = inject(AppConfigService);

  private get base(): string {
    return `${this.config.config.api.baseUrl}/agents`;
  }

  list(query: PageQuery): Observable<Page<Agent>> {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.q.trim()) params = params.set('q', query.q.trim());
    return this.http.get<Page<Agent>>(this.base, { params });
  }

  options(): Observable<AgentOption[]> {
    return this.http.get<AgentOption[]>(`${this.base}/options`);
  }

  nextCode(): Observable<string> {
    return this.http.get<{ code: string }>(`${this.base}/next-code`).pipe(map((r) => r.code));
  }

  create(input: AgentInput): Observable<Agent> {
    return this.http.post<Agent>(this.base, input);
  }

  update(id: string, input: AgentInput): Observable<Agent> {
    return this.http.patch<Agent>(`${this.base}/${id}`, input);
  }
}
