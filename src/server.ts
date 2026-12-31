import { seed } from './db/seed';
'use strict';
/* Vidyenzo: education ERP by Kenzo Infosystems Private Limited. Needs Node.js 24 or newer. */
import http from 'node:http';
import { PORT, HOST, LOCAL, ALLOW_DEMO } from './config';
import { db, val, setting } from './core/db';
import { friendly } from './core/errors';
import { send } from './core/http';
import { handle } from './routes/router';

if (!val('SELECT 1 FROM users')) {
  if (!LOCAL && !ALLOW_DEMO) {
    console.error('The database is empty. Create your institute first:\n  node dist/scripts/init.js admin@college.edu "College name"');
    process.exit(1);
  }
  console.log('Creating the demo institute...');
  seed();
}
if (setting('demo') === '1' && !LOCAL && !ALLOW_DEMO) {
  console.error('This database holds demo logins with a published password, so it only runs on this computer.\nCreate a real database with "node dist/scripts/init.js", or set ALLOW_DEMO=1 to accept the risk.');
  process.exit(1);
}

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
