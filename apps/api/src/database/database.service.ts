import { Injectable, OnModuleInit } from '@nestjs/common';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ENTITIES, PERMS } from '@vidyenzo/shared';
import { DATA } from '../config/app.config';

const SQLT: Record<string, string> = {
  num: 'REAL',
  money: 'REAL',
  bool: 'INTEGER DEFAULT 0',
  ref: 'INTEGER',
  file: 'INTEGER',
};

const col = (f: { name: string; type: string; ref?: string }): string =>
  `${f.name} ${SQLT[f.type] || 'TEXT'}${
    f.type === 'ref' ? ` REFERENCES ${f.ref}(id)` : f.type === 'file' ? ' REFERENCES files(id)' : ''
  }`;

@Injectable()
export class DatabaseService implements OnModuleInit {
  public readonly DATA = DATA;
  public readonly db: DatabaseSync;
  private readonly cache = new Map<string, StatementSync>();
  private depth = 0;

  constructor() {
    fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
    this.db = new DatabaseSync(path.join(DATA, 'vidyenzo.db'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    this.syncSchema();
  }

  onModuleInit(): void {
    // Schema already initialized in constructor so dependent providers can query safely during init
  }

  private prep(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(sql, s);
    }
    return s;
  }

  private clean(p: any[]): any[] {
    return p.map(v => (v === undefined ? null : typeof v === 'boolean' ? +v : v));
  }

  all<T = any>(sql: string, ...p: any[]): T[] {
    return this.prep(sql).all(...this.clean(p)) as T[];
  }

  get<T = any>(sql: string, ...p: any[]): T | undefined {
    return this.prep(sql).get(...this.clean(p)) as T | undefined;
  }

  run(sql: string, ...p: any[]) {
    return this.prep(sql).run(...this.clean(p));
  }

  val<T = any>(sql: string, ...p: any[]): T | undefined {
    const r = this.get<Record<string, T>>(sql, ...p);
    return r ? Object.values(r)[0] : undefined;
  }

  tx<T>(fn: () => T): T {
    const sp = 'sp' + this.depth;
    this.db.exec(this.depth ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
    this.depth++;
    try {
      const r = fn();
      this.depth--;
      this.db.exec(this.depth ? `RELEASE ${sp}` : 'COMMIT');
      return r;
    } catch (e) {
      this.depth--;
      this.db.exec(this.depth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
      throw e;
    }
  }

  insert(table: string, o: Record<string, any>): number {
    const k = Object.keys(o);
    return Number(
      this.run(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...Object.values(o))
        .lastInsertRowid,
    );
  }

  update(table: string, id: number, o: Record<string, any>): void {
    const k = Object.keys(o);
    if (!k.length) return;
    this.run(`UPDATE ${table} SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, ...Object.values(o), id);
  }

  private syncSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS role_perms(role TEXT, module TEXT, level INTEGER, PRIMARY KEY(role,module));
      CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, n INTEGER);
    `);

    this.tx(() => {
      for (const e of Object.values(ENTITIES)) {
        this.db.exec(
          `CREATE TABLE IF NOT EXISTS ${e.key}(id INTEGER PRIMARY KEY AUTOINCREMENT, ${e.fields.map(col).join(', ')}, created_at TEXT DEFAULT (datetime('now','localtime')), created_by INTEGER)`,
        );
        const have = new Set(this.all<{ name: string }>(`PRAGMA table_info(${e.key})`).map(c => c.name));
        for (const f of e.fields) {
          if (!have.has(f.name)) this.db.exec(`ALTER TABLE ${e.key} ADD COLUMN ${col(f)}`);
          if (f.unique) {
            this.db.exec(
              `CREATE UNIQUE INDEX IF NOT EXISTS u_${e.key}_${f.name} ON ${e.key}(${f.name}${SQLT[f.type] ? '' : ' COLLATE NOCASE'})`,
            );
          } else if (f.ref) {
            this.db.exec(`CREATE INDEX IF NOT EXISTS i_${e.key}_${f.name} ON ${e.key}(${f.name})`);
          }
        }
        if (e.uniq) this.db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS u_${e.key} ON ${e.key}(${e.uniq})`);
      }

      // Credentials live apart from the users table so generic reads can never return them
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS credentials(user_id INTEGER PRIMARY KEY REFERENCES users(id), hash TEXT, must_change INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
        CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, title TEXT, body TEXT, link TEXT, seen INTEGER DEFAULT 0, at TEXT DEFAULT (datetime('now','localtime')));
        CREATE INDEX IF NOT EXISTS i_notif ON notifications(user_id,seen);
        CREATE TABLE IF NOT EXISTS election_voters(election_id INTEGER, student_id INTEGER, PRIMARY KEY(election_id,student_id)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS survey_respondents(survey_id INTEGER, user_id INTEGER, PRIMARY KEY(survey_id,user_id)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS survey_answers(id TEXT PRIMARY KEY, survey_id INTEGER, question_id INTEGER, user_id INTEGER, value TEXT) WITHOUT ROWID;
      `);

      for (const [role, mods] of Object.entries(PERMS)) {
        for (const [m, l] of Object.entries(mods)) {
          this.run('INSERT OR IGNORE INTO role_perms VALUES(?,?,?)', role, m, l);
        }
      }
    });
  }

  setting(k: string, d = ''): string {
    return this.val<string>('SELECT value FROM settings WHERE key=?', k) ?? d;
  }

  setSetting(k: string, v: string | number): void {
    this.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
  }

  next(prefix: string, width = 4): string {
    this.run('INSERT INTO counters VALUES(?,1) ON CONFLICT(name) DO UPDATE SET n=n+1', prefix);
    return prefix + String(this.val<number>('SELECT n FROM counters WHERE name=?', prefix)).padStart(width, '0');
  }

  private pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  iso(d: Date): string {
    return `${d.getFullYear()}-${this.pad(d.getMonth() + 1)}-${this.pad(d.getDate())}`;
  }

  today(): string {
    return this.iso(new Date());
  }

  now(): string {
    const d = new Date();
    return `${this.iso(d)} ${this.pad(d.getHours())}:${this.pad(d.getMinutes())}`;
  }

  addDays(s: string, n: number): string {
    const d = new Date(s + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return this.iso(d);
  }

  money(n: number | string | null | undefined): number {
    return Math.round((Number(n) || 0) * 100) / 100;
  }
}
