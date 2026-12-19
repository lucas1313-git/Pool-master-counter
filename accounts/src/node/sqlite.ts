// Node only: the SqlDatabase interface (D1's shape) over node:sqlite, plus the migration runner.
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqlDatabase, SqlRunResult, SqlStatement, SqlValue } from '../db.ts';

class NodeStatement implements SqlStatement {
  private readonly owner: NodeSqliteDatabase;
  readonly sql: string;
  readonly params: SqlValue[];
  constructor(owner: NodeSqliteDatabase, sql: string, params: SqlValue[] = []) {
    this.owner = owner;
    this.sql = sql;
    this.params = params;
  }
  bind(...values: SqlValue[]): SqlStatement {
    for (const v of values) {
      if (v !== null && typeof v !== 'string' && typeof v !== 'number') {
        throw new TypeError(`unsupported SQL parameter type: ${typeof v}`); // same rule as D1
      }
    }
    return new NodeStatement(this.owner, this.sql, values);
  }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return this.firstSync<T>();
  }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    const rows = this.owner.statement(this.sql).all(...(this.params as SQLInputValue[]));
    return { results: rows.map((r) => ({ ...r }) as T) };
  }
  async run(): Promise<SqlRunResult> {
    return this.runSync();
  }
  firstSync<T>(): T | null {
    const row = this.owner.statement(this.sql).get(...(this.params as SQLInputValue[]));
    return row ? ({ ...row } as T) : null;
  }
  /**
   * `changes` counted as D1 counts them: every row the statement changed, including the rows its foreign keys'
   * ON DELETE CASCADE / SET NULL changed (SQLite's total_changes() before and after). node:sqlite's own count
   * leaves those out, so code that wanted exactly 1 passed here and failed on D1 (security review 2026-12-07:
   * removing or leaving as a member linked to a roster name answered 409 on Workers - after it had happened).
   */
  runSync(): SqlRunResult {
    const before = this.owner.totalChanges();
    this.owner.statement(this.sql).run(...(this.params as SQLInputValue[]));
    return { meta: { changes: this.owner.totalChanges() - before } };
  }
}

export class NodeSqliteDatabase implements SqlDatabase {
  readonly raw: DatabaseSync;
  private readonly cache = new Map<string, StatementSync>();

  constructor(path: string) {
    this.raw = new DatabaseSync(path);
    // D1 always enforces foreign keys; do the same. WAL + busy timeout for a file shared with a CLI.
    this.raw.exec('PRAGMA foreign_keys = ON');
    if (path !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL');
      this.raw.exec('PRAGMA busy_timeout = 5000');
    }
  }

  statement(sql: string): StatementSync {
    let stmt = this.cache.get(sql);
    if (!stmt) {
      stmt = this.raw.prepare(sql);
      this.cache.set(sql, stmt);
    }
    return stmt;
  }

  prepare(sql: string): SqlStatement {
    return new NodeStatement(this, sql);
  }

  /** SQLite's total_changes(): rows changed on this connection so far, cascades included. */
  totalChanges(): number {
    return Number((this.statement('SELECT total_changes() AS n').get() as { n: number | bigint }).n);
  }

  /**
   * Like D1: all statements in one transaction, rolled back if any fails. Each result is
   * { results, meta: { changes } } as D1 gives it - `results` holds the rows of a RETURNING clause.
   */
  async batch(statements: SqlStatement[]): Promise<unknown[]> {
    const results: unknown[] = [];
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      for (const s of statements) {
        if (!(s instanceof NodeStatement)) throw new TypeError('batch() takes statements from this database');
        if (/\bRETURNING\b/i.test(s.sql)) {
          const rows = this.statement(s.sql)
            .all(...(s.params as SQLInputValue[]))
            .map((r) => ({ ...r }));
          results.push({ results: rows, meta: { changes: rows.length } });
        } else {
          results.push({ results: [], ...s.runSync() });
        }
      }
      this.raw.exec('COMMIT');
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
    return results;
  }

  close(): void {
    this.cache.clear();
    this.raw.close();
  }
}

/**
 * Applies the .sql files of `dir` that haven't been applied yet, in name order, each in a transaction.
 * Uses the same bookkeeping table as `wrangler d1 migrations apply` (d1_migrations).
 */
export function applyMigrations(db: NodeSqliteDatabase, dir: string): string[] {
  db.raw.exec(`CREATE TABLE IF NOT EXISTS d1_migrations(
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`);
  const applied = new Set(
    db.raw
      .prepare('SELECT name FROM d1_migrations')
      .all()
      .map((r) => String(r.name)),
  );
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const done: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    db.raw.exec('BEGIN IMMEDIATE');
    try {
      db.raw.exec(sql);
      db.raw.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(file);
      db.raw.exec('COMMIT');
    } catch (err) {
      db.raw.exec('ROLLBACK');
      throw new Error(`migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    done.push(file);
  }
  return done;
}

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

/** Opens (or creates) a database file and brings its schema up to date. */
export function openDatabase(path: string, migrationsDir: string = MIGRATIONS_DIR): NodeSqliteDatabase {
  const db = new NodeSqliteDatabase(path);
  applyMigrations(db, migrationsDir);
  return db;
}
