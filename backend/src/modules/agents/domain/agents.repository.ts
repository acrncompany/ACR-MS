import {
  AgentAuditSpec,
  AgentInput,
  AgentOption,
  AgentPage,
  AgentQuery,
  AgentRecord,
} from './agent.records.js';

export abstract class AgentsRepository {
  abstract list(query: AgentQuery): Promise<AgentPage>;
  /** Every agent (code and name only) for dropdowns, ordered by name. */
  abstract options(): Promise<AgentOption[]>;
  /** Preview of the code the next create will get (reserves nothing). */
  abstract peekNextCode(): Promise<string>;
  /** Issues the code and inserts the row in ONE transaction together with the audit row. */
  abstract create(input: AgentInput, audit: AgentAuditSpec): Promise<AgentRecord>;
  /** Updates the details (never the code) and audits in the same transaction; null if missing. */
  abstract update(id: string, input: AgentInput, audit: AgentAuditSpec): Promise<AgentRecord | null>;
}
