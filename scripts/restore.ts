/* Puts a backup into an empty database.  Usage: node dist/scripts/restore.js <backup file> */
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dump, load, differences } from '../src/db/transfer';

const file = process.argv[2];
if (!file) { console.error('Usage: node dist/scripts/restore.js <backup file>\nDATABASE_URL must point to an empty database.'); process.exit(1); }
const data = JSON.parse(gunzipSync(fs.readFileSync(file)).toString());
try { load(data); } catch (e: any) { console.error(e.message); process.exit(1); }
const bad = differences(data, dump());
if (bad.length) { console.error('These tables differ from the backup: ' + bad.join(', ')); process.exit(1); }
console.log(`Restored ${data.users.length} logins and ${Object.values(data).reduce((n: number, r: any) => n + r.length, 0)} rows.`);
