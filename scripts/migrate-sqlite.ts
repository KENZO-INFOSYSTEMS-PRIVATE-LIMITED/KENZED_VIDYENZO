/* Moves an old SQLite data folder into the empty PostgreSQL database at DATABASE_URL. The old folder is only read.
   Usage: node dist/scripts/migrate-sqlite.js <data folder> <file for new passwords> */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { check, hash } from '../src/core/auth';
import { all, run, setSetting, setting, tx } from '../src/core/db';
import { DEMO_PASSWORD } from '../src/db/seed';
import { TABLES, Tables, differences, dump, load } from '../src/db/transfer';

const [, , from, list] = process.argv, stop = (m: string): never => { console.error(m); process.exit(1); };
if (!from || !list) stop('Usage: node dist/scripts/migrate-sqlite.js <data folder> <file for new passwords>');
const file = path.join(from, 'vidyenzo.db');
if (!fs.existsSync(file)) stop('No vidyenzo.db in ' + from);
if (fs.existsSync(list)) stop(list + ' already exists. Choose another file.');

const old = new DatabaseSync(file, { readOnly: true });
const names = new Set(old.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r: any) => r.name));
const PASSING = ['sessions', 'otps', 'auth_steps', 'webauthn_challenges']; // sign-ins in progress; people sign in again
const extra = [...names].filter(n => !String(n).startsWith('sqlite_') && !TABLES.includes(n as string) && (old.prepare(`SELECT count(*) n FROM ${n}`).get() as any).n);
if (extra.length) stop('These tables have no place in the new database: ' + extra.join(', '));
const data: Tables = Object.fromEntries(TABLES.map(t => [t, names.has(t) && !PASSING.includes(t) ? old.prepare(`SELECT * FROM ${t}`).all().map(r => ({ ...r })) : []]));
data.file_data = data.files.map(f => ({ file_id: f.id, data: '\\x' + fs.readFileSync(path.join(from, 'uploads', f.stored)).toString('hex') }));
old.close();

try { load(data); } catch (e: any) { stop(e.message); }
const bad = differences(data, dump());
if (bad.length) stop('These tables differ from the old database: ' + bad.join(', '));
console.log(`Copied and compared ${Object.values(data).reduce((n, r) => n + r.length, 0)} rows in ${TABLES.filter(t => data[t].length).length} tables.`);

// The sample logins share a password that is published with the source code, so each of them gets its own
const weak = all('SELECT u.id,u.username,u.name,u.role,c.hash FROM users u JOIN credentials c ON c.user_id=u.id ORDER BY u.id').filter(u => check(DEMO_PASSWORD, u.hash));
if (weak.length) {
  const word = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from(crypto.randomBytes(12), b => a[b % a.length]).join('').replace(/(.{4})(?=.)/g, '$1-'); };
  const fresh = weak.map(u => ({ ...u, password: word() }));
  fs.writeFileSync(list, 'Role,Name,Username,Password\r\n' + fresh.map(u => [u.role, u.name, u.username, u.password].map(x => `"${x}"`).join(',')).join('\r\n') + '\r\n', { mode: 0o600 });
  tx(() => { for (const u of fresh) run('UPDATE credentials SET hash=? WHERE user_id=?', hash(u.password), u.id); setSetting('demo', 0); });
  console.log(`${weak.length} logins used the published demo password. Their new passwords are in ${list}`);
}
if (setting('demo') === '1') setSetting('demo', 0);
