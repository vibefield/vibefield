/** Token counts in rosetta's names; a missing one is 0. */
export interface SpendTokens {
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  cache_write_1h?: number;
  thinking?: number;
}

export interface SpendRequest {
  root: string;
  /** the subagent that made it */
  member?: string;
  /** the subagent's kind */
  kind?: string;
  model: string;
  /** epoch ms */
  at: number;
  tokens?: SpendTokens;
  /** whole micro-dollars; absent: the model has no price */
  cost?:
    | { input?: number; cache_write?: number; cache_read?: number; output?: number; other?: number }
    | undefined;
  /** the agent wrote down no output for it */
  unrecorded?: boolean;
}

export interface SpendScript {
  requests?: SpendRequest[];
  worked?: Record<string, Array<[number, number]>>;
  runtimes?: Record<string, string>;
  withheld?: string[];
  status?: number | undefined;
}

export function spendAnswer(
  script: SpendScript,
  query: URLSearchParams,
  nowMs?: number,
): { status: number; body: unknown };
