/* Moves whole databases: used by backup, restore and the move from the old SQLite file. */
import { all, db, get, run, tx, val } from '../core/db';
import { ENTITIES } from '../domain/model';

export type Tables = Record<string, any[]>;
export const TABLES = [...Object.keys(ENTITIES), 'settings', 'role_perms', 'counters', 'credentials', 'sessions', 'otps', 'mpins', 'auth_steps', 'webauthn_credentials', 'totp', 'webauthn_challenges', 'notifications', 'election_voters', 'survey_respondents', 'survey_answers', 'file_data'];

/** Everything at one moment. File contents become text, so the result can be written as JSON. */
export const dump = (): Tables => tx(() => Object.fromEntries(TABLES.map(t => [t, t === 'file_data' ? all("SELECT file_id, '\\x'||encode(data,'hex') AS data FROM file_data") : all(`SELECT * FROM ${t}`)])));

/** Fills an empty database: all of it or nothing. */
export function load(data: Tables): void {
  tx(() => {
    if (val('SELECT 1 FROM users LIMIT 1')) throw new Error('This database already has users in it. Nothing was changed.');
    db.exec("SET CONSTRAINTS ALL DEFERRED; DELETE FROM role_perms; DELETE FROM counters; DELETE FROM settings WHERE key<>'schema_version'; DELETE FROM ledgers");
    for (const t of TABLES) {
      const rows = (data[t] || []).filter(r => t !== 'settings' || r.key !== 'schema_version');
      if (!rows.length) continue;
      const have = new Set(all('SELECT column_name c FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?', t).map(r => r.c));
      const cols = Object.keys(rows[0]).filter(c => have.has(c)).join(',');
      for (let i = 0, part: string[] = [], size = 0; i < rows.length; i++) {
        const j = JSON.stringify(rows[i]); part.push(j); size += j.length;
        if (size > 2e6 || i === rows.length - 1) { run(`INSERT INTO ${t}(${cols}) SELECT ${cols} FROM json_populate_recordset(null::${t}, ?::json)`, '[' + part.join(',') + ']'); part = []; size = 0; }
      }
    }
    // New records continue after the highest number copied
    get('SELECT ' + [...Object.keys(ENTITIES), 'notifications'].map(t => `setval(pg_get_serial_sequence('${t}','id'), coalesce((SELECT max(id) FROM ${t}),0)+1, false)`).join(','));
  });
}

/** Lists every difference between two copies. */
export function differences(a: Tables, b: Tables, skip: string[] = []): string[] {
  const bad: string[] = [], text = (r: any, keys: string[]) => JSON.stringify(keys.map(k => r[k] === null || r[k] === undefined ? null : String(r[k])));
  for (const t of TABLES) {
    if (skip.includes(t)) continue;
    const x = (a[t] || []).filter(r => r.key !== 'schema_version'), y = (b[t] || []).filter(r => r.key !== 'schema_version'), keys = Object.keys(x[0] || {});
    const s = new Set(y.map(r => text(r, keys)));
    if (x.length !== y.length || x.some(r => !s.has(text(r, keys)))) bad.push(`${t} (${x.length} rows, ${y.length} copied)`);
  }
  return bad;
}
