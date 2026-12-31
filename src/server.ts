import { seed, createInstitute } from './db/seed';
'use strict';
/* Vidyenzo: education ERP by Kenzo Infosystems Private Limited. Needs Node.js 24 or newer. */
import http from 'node:http';
import { PORT, HOST, LOCAL, ALLOW_DEMO, DATA_IS_TEMPORARY } from './config';
import { db, val, setting } from './core/db';
import { friendly } from './core/errors';
import { send } from './core/http';
import { handle } from './routes/router';

if (!val('SELECT 1 FROM users')) {
  // Values pasted into a hosting dashboard often carry quotes or spaces
  const given = (k: string) => (process.env[k] || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  const email = given('ADMIN_EMAIL'), name = given('INSTITUTE_NAME');
  if (!email && !name && (LOCAL || ALLOW_DEMO)) {
    console.log('Creating the demo institute...');
    seed();
  } else {
    // Online, an empty database becomes a real institute, never a demo. Both values are optional: the name can be changed in Settings.
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (email && !valid) console.warn('ADMIN_EMAIL is not an email address, so the administrator is called "admin".');
    const u = createInstitute(valid ? email : 'admin', name || 'Your Institute');
    console.log(`Institute created. Sign in as ${u.username} with the one-time password: ${u.password}`);
  }
}
if (setting('demo') === '1' && !LOCAL && !ALLOW_DEMO) {
  console.error('This database holds demo logins with a published password, so it only runs on this computer.\nCreate a real database with "node dist/scripts/init.js", or set ALLOW_DEMO=1 to accept the risk.');
  process.exit(1);
}

if (DATA_IS_TEMPORARY) console.warn('WARNING: no volume is attached, so every record and upload is lost at the next deploy. Attach a volume to this service.');

const server = http.createServer((req, res) =>
  handle(req, res).catch(e => {
    const f = friendly(e);
    if (res.headersSent) return res.destroy();
    if (/^\/(print|files)\//.test(req.url)) send(res, f.status, f.message, 'text/plain; charset=utf-8');
    else send(res, f.status, { error: f.message }, undefined, f.status === 413 ? { Connection: 'close' } : {});
  })
);

server.listen(PORT, HOST, () => {
  console.log(`Vidyenzo is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

// Finish open requests and close the database cleanly when the service is stopped or updated
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => {
  if (stopping) return;
  stopping = true;
  const end = () => { db.close(); process.exit(0); };
  server.close(end);
  setTimeout(end, 8000).unref();
});
