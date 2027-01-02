import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const migrations = fileURLToPath(new URL('../worker/migrations/', import.meta.url));

class Statement {
  constructor(db, sql, values = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }
  bind(...values) {
    return new Statement(this.db, this.sql, values);
  }
  execute() {
    return { results: this.db.prepare(this.sql).all(...this.values) };
  }
  async all() {
    return this.execute();
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.values) ?? null;
  }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

// Implement only the D1 methods used by the shared monitoring core. SQL and its
// transactional semantics remain identical in SQLite and Cloudflare D1.
export function openLocalDatabase(file) {
  const sql = new DatabaseSync(file);
  try {
    sql.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL');
    // Refuse to adopt or overwrite a database that was not created by this launcher.
    const known = sql
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all();
    if (known.length && !known.some((row) => row.name === 'hex_local_migrations'))
      throw new Error('O arquivo SQLite não pertence a uma instalação local da Hex.');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS hex_local_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)',
    );
    const applied = new Set(
      sql
        .prepare('SELECT name FROM hex_local_migrations')
        .all()
        .map((x) => x.name),
    );
    for (const name of readdirSync(migrations)
      .filter((n) => /^\d{4}_[a-z0-9_]+\.sql$/.test(n))
      .sort()) {
      if (applied.has(name)) continue;
      sql.exec('BEGIN IMMEDIATE');
      try {
        sql.exec(readFileSync(new URL('../worker/migrations/' + name, import.meta.url), 'utf8'));
        sql
          .prepare('INSERT INTO hex_local_migrations(name,applied_at) VALUES (?,?)')
          .run(name, Date.now());
        sql.exec('COMMIT');
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
    // Local-only policy table; Workers/D1 never use or expose LAN verification.
    sql.exec(`CREATE TABLE IF NOT EXISTS hex_local_target_proofs (
      monitor_id TEXT PRIMARY KEY REFERENCES monitors(id) ON DELETE CASCADE,
      origin TEXT NOT NULL,
      addresses TEXT NOT NULL,
      challenge TEXT NOT NULL CHECK(length(challenge)=43),
      expires_at INTEGER NOT NULL,
      verified_at INTEGER
    )`);
    return {
      prepare: (statement) => new Statement(sql, statement),
      async batch(statements) {
        sql.exec('BEGIN IMMEDIATE');
        try {
          const results = statements.map((s) => s.execute());
          sql.exec('COMMIT');
          return results;
        } catch (error) {
          sql.exec('ROLLBACK');
          throw error;
        }
      },
      close: () => sql.close(),
    };
  } catch (error) {
    sql.close();
    throw error;
  }
}
