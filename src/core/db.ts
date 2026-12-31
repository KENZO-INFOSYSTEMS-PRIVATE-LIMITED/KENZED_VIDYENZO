import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../config';
import { ENTITIES, PERMS } from '../domain/model';

fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'vidyenzo.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

const cache = new Map<string, any>();
const prep = (sql: string): any => {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    if (cache.size > 500) cache.clear();
    cache.set(sql, s);
  }
  return s;
};
const clean = (p: any[]): any[] => p.map(v => v === undefined ? null : typeof v === 'boolean' ? +v : v);
const all = (sql: string, ...p: any[]): any[] => prep(sql).all(...clean(p));
const get = (sql: string, ...p: any[]): any => prep(sql).get(...clean(p));
const run = (sql: string, ...p: any[]): any => prep(sql).run(...clean(p));
const val = (sql: string, ...p: any[]): any => { const r = get(sql, ...p); return r ? Object.values(r)[0] : undefined; };

let depth = 0;
function tx(fn: () => any): any {
  const sp = 'sp' + depth;
  db.exec(depth ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    depth--;
    db.exec(depth ? `RELEASE ${sp}` : 'COMMIT');
    return r;
  } catch (e) {
    depth--;
    db.exec(depth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
    throw e;
  }
}

function insert(table: string, o: Record<string, any>): number {
  const k = Object.keys(o);
  return Number(run(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...Object.values(o)).lastInsertRowid);
}

function update(table: string, id: any, o: Record<string, any>): void {
  const k = Object.keys(o);
  if (!k.length) return;
  run(`UPDATE ${table} SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, ...Object.values(o), id);
}

/* ---------- Schema: created from the model; new columns are added on upgrade ---------- */
const SQLT = { num: 'REAL', money: 'REAL', bool: 'INTEGER DEFAULT 0', ref: 'INTEGER', file: 'INTEGER' };
const col = f => `${f.name} ${SQLT[f.type] || 'TEXT'}${f.type === 'ref' ? ` REFERENCES ${f.ref}(id)` : f.type === 'file' ? ' REFERENCES files(id)' : ''}`;
db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS role_perms(role TEXT, module TEXT, level INTEGER, PRIMARY KEY(role,module));
CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, n INTEGER);`);
tx(() => {
  for (const e of Object.values(ENTITIES)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${e.key}(id INTEGER PRIMARY KEY AUTOINCREMENT, ${e.fields.map(col).join(', ')}, created_at TEXT DEFAULT (datetime('now','localtime')), created_by INTEGER)`);
    const have = new Set(all(`PRAGMA table_info(${e.key})`).map(c => c.name));
    for (const f of e.fields) {
      if (!have.has(f.name)) db.exec(`ALTER TABLE ${e.key} ADD COLUMN ${col(f)}`);
      if (f.unique) db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS u_${e.key}_${f.name} ON ${e.key}(${f.name}${SQLT[f.type] ? '' : ' COLLATE NOCASE'})`);
      else if (f.ref) db.exec(`CREATE INDEX IF NOT EXISTS i_${e.key}_${f.name} ON ${e.key}(${f.name})`);
    }
    if (e.uniq) db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS u_${e.key} ON ${e.key}(${e.uniq})`);
  }
  // Credentials live apart from the users table so generic reads can never return them
  db.exec(`
  CREATE TABLE IF NOT EXISTS credentials(user_id INTEGER PRIMARY KEY REFERENCES users(id), hash TEXT, must_change INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER, via TEXT);
  CREATE TABLE IF NOT EXISTS otps(contact TEXT PRIMARY KEY, user_id INTEGER, hash TEXT, expires INTEGER, fails INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS mpins(user_id INTEGER PRIMARY KEY REFERENCES users(id), hash TEXT, fails INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS auth_steps(token TEXT PRIMARY KEY, user_id INTEGER, purpose TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS webauthn_credentials(cred_id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), public_key TEXT, counter INTEGER DEFAULT 0, created TEXT DEFAULT (datetime('now','localtime')));
  CREATE TABLE IF NOT EXISTS totp(user_id INTEGER PRIMARY KEY REFERENCES users(id), secret TEXT, confirmed INTEGER DEFAULT 0, last_step INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS webauthn_challenges(user_id INTEGER, kind TEXT, challenge TEXT, expires INTEGER, PRIMARY KEY(user_id, kind));
  CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, title TEXT, body TEXT, link TEXT, seen INTEGER DEFAULT 0, at TEXT DEFAULT (datetime('now','localtime')));
  CREATE INDEX IF NOT EXISTS i_notif ON notifications(user_id,seen);
  CREATE TABLE IF NOT EXISTS election_voters(election_id INTEGER, student_id INTEGER, PRIMARY KEY(election_id,student_id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS survey_respondents(survey_id INTEGER, user_id INTEGER, PRIMARY KEY(survey_id,user_id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS survey_answers(id TEXT PRIMARY KEY, survey_id INTEGER, question_id INTEGER, user_id INTEGER, value TEXT) WITHOUT ROWID;`);
  if (!all('PRAGMA table_info(sessions)').some(c => c.name === 'via')) db.exec('ALTER TABLE sessions ADD COLUMN via TEXT');
  // Sign-in codes used to wait in this queue as readable text; they are now sent at once and never stored
  run("DELETE FROM outbox WHERE subject='Your sign-in code' AND body LIKE 'Your sign-in code is %'");
  for (const [role, mods] of Object.entries(PERMS)) {
    for (const [m, l] of Object.entries(mods)) {
      run('INSERT OR IGNORE INTO role_perms VALUES(?,?,?)', role, m, l);
    }
  }
});

const setting = (k: string, d: any = ''): any => val('SELECT value FROM settings WHERE key=?', k) ?? d;
const setSetting = (k: string, v: any) => run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
/** Gap-free running numbers, e.g. next('INV-2026-', 5) -> INV-2026-00001 */
function next(prefix, width = 4) {
  run('INSERT INTO counters VALUES(?,1) ON CONFLICT(name) DO UPDATE SET n=n+1', prefix);
  return prefix + String(val('SELECT n FROM counters WHERE name=?', prefix)).padStart(width, '0');
}
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const now = () => { const d = new Date(); return `${iso(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const money = n => Math.round((Number(n) || 0) * 100) / 100;

export { db, DATA, all, get, run, val, tx, insert, update, setting, setSetting, next, today, now, addDays, iso, money };
