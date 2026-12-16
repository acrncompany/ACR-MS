/** One agent: someone who refers work to the company. */
export interface Agent {
  id: string;
  /** AGT-0001... Issued by the server once, never changes, never typed in. */
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string | null;
}

/** What the user types: the server issues the code. */
export interface AgentInput {
  name: string;
  address: string;
  phone: string;
  email: string;
}

/** A row of the work sheet's Reference dropdown. */
export interface AgentOption {
  id: string;
  code: string;
  name: string;
}
