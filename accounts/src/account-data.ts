// The account_data table: one JSON document per (account, collection, doc id). Reserved for syncing
// the app's local data later - no route uses it yet. Every function takes the account id first and
// every query filters on it, so a caller can only reach its own account's rows. The account id must
// come from the signed-in session (session.user.account_id), never from the request.
import type { SqlDatabase } from './db.ts';

export interface AccountDoc {
  collection: string;
  docId: string;
  data: unknown;
  updatedAt: number;
}

const NAME = /^[A-Za-z0-9_.:-]{1,128}$/;

function checkNames(collection: string, docId?: string): void {
  if (!NAME.test(collection)) throw new Error('invalid collection name');
  if (docId !== undefined && !NAME.test(docId)) throw new Error('invalid document id');
}

export async function putDoc(
  db: SqlDatabase,
  accountId: string,
  collection: string,
  docId: string,
  data: unknown,
  userId: string | null,
  now: number,
): Promise<void> {
  checkNames(collection, docId);
  await db
    .prepare(
      `INSERT INTO account_data (account_id, collection, doc_id, data, created_at, updated_at, updated_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)
       ON CONFLICT (account_id, collection, doc_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(accountId, collection, docId, JSON.stringify(data), now, userId)
    .run();
}

export async function getDoc(db: SqlDatabase, accountId: string, collection: string, docId: string): Promise<AccountDoc | null> {
  checkNames(collection, docId);
  const row = await db
    .prepare('SELECT collection, doc_id, data, updated_at FROM account_data WHERE account_id = ?1 AND collection = ?2 AND doc_id = ?3')
    .bind(accountId, collection, docId)
    .first<{ collection: string; doc_id: string; data: string; updated_at: number }>();
  return row ? { collection: row.collection, docId: row.doc_id, data: JSON.parse(row.data), updatedAt: row.updated_at } : null;
}

export async function listDocs(db: SqlDatabase, accountId: string, collection: string): Promise<AccountDoc[]> {
  checkNames(collection);
  const { results } = await db
    .prepare('SELECT collection, doc_id, data, updated_at FROM account_data WHERE account_id = ?1 AND collection = ?2 ORDER BY doc_id')
    .bind(accountId, collection)
    .all<{ collection: string; doc_id: string; data: string; updated_at: number }>();
  return results.map((r) => ({ collection: r.collection, docId: r.doc_id, data: JSON.parse(r.data), updatedAt: r.updated_at }));
}

export async function deleteDoc(db: SqlDatabase, accountId: string, collection: string, docId: string): Promise<boolean> {
  checkNames(collection, docId);
  const result = await db
    .prepare('DELETE FROM account_data WHERE account_id = ?1 AND collection = ?2 AND doc_id = ?3')
    .bind(accountId, collection, docId)
    .run();
  return result.meta.changes > 0;
}
