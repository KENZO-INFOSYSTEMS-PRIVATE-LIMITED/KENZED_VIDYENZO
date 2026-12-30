import { seed } from './db/seed';
'use strict';
/* Vidyenzo: education ERP by Kenzo Infosystems Private Limited. Needs Node.js 24 or newer and no packages. */
import http from 'node:http';
import { PORT, HOST, LOOPBACK, ALLOW_DEMO } from './config';
import { val, setting } from './core/db';
import { friendly } from './core/errors';
import { send } from './core/http';
import { handle } from './routes/router';

if (!val('SELECT 1 FROM users')) {
  console.log('Creating the demo institute...');
  seed();
}
if (setting('demo') === '1' && !LOOPBACK && !ALLOW_DEMO) {
  console.error('This database holds demo logins with a published password, so it only runs on this computer.\nCreate a real database with "node scripts/init.js", or set ALLOW_DEMO=1 to accept the risk.');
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
