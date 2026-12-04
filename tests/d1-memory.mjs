// An in-memory stand-in for Cloudflare D1 on Node's built-in SQLite, so the account
// Worker's real SQL runs in tests. Batches run synchronously inside one transaction.
import {DatabaseSync} from 'node:sqlite';

export function memoryD1() {
  const db = new DatabaseSync(':memory:');
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...values) => statement(sql, values),
    runNow() {
      const result = db.prepare(sql).run(...args);
      return {success: true, meta: {changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid)}};
    },
    async run() { return this.runNow(); },
    async first(column) {
      const row = db.prepare(sql).get(...args);
      if (row === undefined) return null;
      return column ? row[column] : {...row};
    },
    async all() { return {success: true, results: db.prepare(sql).all(...args).map(row => ({...row}))}; },
  });
  return {
    prepare: sql => statement(sql),
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map(item => item.runNow());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    sqlite: db,
  };
}
