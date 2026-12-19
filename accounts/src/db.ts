// The one database interface the code is written against: the part of Cloudflare D1's API that we
// use. On Workers the D1 binding (env.DB) is passed in as it is; on Node, src/node/sqlite.ts gives the
// same shape over node:sqlite. Keep to this subset so both runtimes behave the same:
//   - positional parameters only ("?" or "?1"), values are string | number | null (no booleans,
//     no undefined - D1 rejects undefined);
//   - batch() runs its statements in one transaction (D1 does; the Node adapter wraps BEGIN/COMMIT).

export type SqlValue = string | number | null;

export interface SqlRunResult {
  meta: { changes: number };
}

export interface SqlStatement {
  bind(...values: SqlValue[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<SqlRunResult>;
}

export interface SqlDatabase {
  prepare(sql: string): SqlStatement;
  batch(statements: SqlStatement[]): Promise<unknown[]>;
}
