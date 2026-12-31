/* Safe copy of the database and uploads while the server keeps running.  Usage: node dist/scripts/backup.js <folder> [how many to keep, default 14] */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from '../src/config';

const stop = (msg: string): never => { console.error(msg); process.exit(1); };
const [, , dest, keepArg] = process.argv, keep = Number(keepArg || 14);
if (!dest || !Number.isInteger(keep) || keep < 1) stop('Usage: node dist/scripts/backup.js <folder> [how many to keep]');
const file = path.join(DATA, 'vidyenzo.db');
if (!fs.existsSync(file)) stop('No database found in ' + DATA);

const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
const name = `vidyenzo-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
const part = path.join(dest, name + '.partial'), done = path.join(dest, name);
fs.mkdirSync(part, { recursive: true });

const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout=10000');
db.prepare('VACUUM INTO ?').run(path.join(part, 'vidyenzo.db'));
db.close();
const copy = new DatabaseSync(path.join(part, 'vidyenzo.db'), { readOnly: true });
const ok = Object.values(copy.prepare('PRAGMA integrity_check').get() as any)[0];
copy.close();
if (ok !== 'ok') stop('The backup failed its integrity check: ' + ok);
fs.cpSync(path.join(DATA, 'uploads'), path.join(part, 'uploads'), { recursive: true });
fs.renameSync(part, done); // the final name appears only when the backup is complete

const old = fs.readdirSync(dest).filter(n => /^vidyenzo-\d{8}-\d{6}$/.test(n)).sort().slice(0, -keep);
for (const n of old) fs.rmSync(path.join(dest, n), { recursive: true, force: true });
console.log(`Backup complete: ${done}${old.length ? ` (${old.length} old removed)` : ''}`);
