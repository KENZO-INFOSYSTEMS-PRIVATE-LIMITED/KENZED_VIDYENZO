/* Writes the whole database, uploaded files included, to one file while the server keeps running.  Usage: node dist/scripts/backup.js <folder> [how many to keep, default 14] */
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { dump, differences } from '../src/db/transfer';

const stop = (msg: string): never => { console.error(msg); process.exit(1); };
const [, , dest, keepArg] = process.argv, keep = Number(keepArg || 14);
if (!dest || !Number.isInteger(keep) || keep < 1) stop('Usage: node dist/scripts/backup.js <folder> [how many to keep]');

const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
const name = `vidyenzo-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json.gz`;
const part = path.join(dest, name + '.partial'), done = path.join(dest, name);
fs.mkdirSync(dest, { recursive: true });
const data = dump();
if (!data.users.length) stop('The database is empty, so no backup was made.');
fs.writeFileSync(part, gzipSync(JSON.stringify(data)), { mode: 0o600 });
if (differences(data, JSON.parse(gunzipSync(fs.readFileSync(part)).toString())).length) stop('The backup could not be read back correctly.');
fs.renameSync(part, done); // the final name appears only when the backup is complete

const old = fs.readdirSync(dest).filter(n => /^vidyenzo-\d{8}-\d{6}\.json\.gz$/.test(n)).sort().slice(0, -keep);
for (const n of old) fs.rmSync(path.join(dest, n), { force: true });
console.log(`Backup complete: ${done}${old.length ? ` (${old.length} old removed)` : ''}`);
