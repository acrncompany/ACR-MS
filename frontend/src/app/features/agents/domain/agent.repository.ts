import { Observable } from 'rxjs';
import { Page, PageQuery } from '../../../core/http/page';
import { Agent, AgentInput, AgentOption } from './agent.models';

export abstract class AgentRepository {
  /** One page of the master. Search (name, code, phone, email) and paging happen on the server. */
  abstract list(query: PageQuery): Observable<Page<Agent>>;
  /** Every agent (code and name) for dropdowns. */
  abstract options(): Observable<AgentOption[]>;
  /** Preview of the code the next create will get (not reserved: the server issues it on save). */
  abstract nextCode(): Observable<string>;
  abstract create(input: AgentInput): Observable<Agent>;
  /** Changes the details only: the code is permanent. */
  abstract update(id: string, input: AgentInput): Observable<Agent>;
}
