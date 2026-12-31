/* Checks the server the way it runs online: behind an HTTPS proxy, with a real institute and a mail server. Run: npm test */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { newDb, dropAll, sql } from './testdb';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vidyenzo-host-'));
let DB = '';
const DIST = path.join(__dirname, '..'), APP = path.join(DIST, 'src', 'server.js'), ORIGIN = 'https://erp.college.example';
let pass = 0, bad = 0, base = '', srv: any;
const ok = (c: any, name: string, info?: any) => { if (c) pass++; else { bad++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } };
const until = async (f: () => any) => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } return null; };
const listen = (s: net.Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as net.AddressInfo).port)));

/* A stand-in mail server that keeps what it receives */
const mails: string[] = [];
let mailDown = false;
const smtp = net.createServer(s => {
  let buf = '', data = false;
  s.on('error', () => {});
  if (mailDown) return s.end('421 down\r\n');
  s.write('220 test\r\n');
  s.on('data', d => {
    buf += d;
    for (;;) {
      if (data) { const e = buf.indexOf('\r\n.\r\n'); if (e < 0) return; mails.push(buf.slice(0, e)); buf = buf.slice(e + 5); data = false; s.write('250 ok\r\n'); continue; }
      const e = buf.indexOf('\r\n'); if (e < 0) return;
      const c = buf.slice(0, e).toUpperCase(); buf = buf.slice(e + 2);
      if (c === 'DATA') { data = true; s.write('354 go\r\n'); } else if (c === 'QUIT') { s.end('221 bye\r\n'); return; } else s.write('250 ok\r\n');
    }
  });
});
const posts: any[] = [];
const gateway = http.createServer((q, r) => { let t = ''; q.on('data', d => t += d); q.on('end', () => { posts.push(JSON.parse(t)); r.end('{}'); }); });

function start(env: any): Promise<{ up: boolean; log: string }> {
  srv = spawn(process.execPath, [APP], { env: { ...process.env, ADMIN_EMAIL: '', INSTITUTE_NAME: '', RAILWAY_ENVIRONMENT_NAME: '', RENDER: '', TZ: '', SMTP_URL: '', MAIL_FROM: '', WEBAUTHN_RP_ID: '', WEBAUTHN_ORIGIN: '', HTTPS: '', TRUST_PROXY: '', ALLOW_DEMO: '', HOST: '127.0.0.1', DATABASE_URL: DB, PORT: new URL(base).port, ...env } });
  let log = '';
  return new Promise(r => {
    const on = (d: any) => { log += d; if (/is running/.test(log)) r({ up: true, log }); };
    srv.stdout.on('data', on); srv.stderr.on('data', on);
    srv.on('exit', () => r({ up: false, log }));
  });
}
const stop = () => new Promise<void>(r => { if (srv.exitCode !== null || srv.signalCode) return r(); srv.on('exit', () => r()); srv.kill(); });

async function req(p: string, method = 'GET', body?: any, o: { ip?: string; cookie?: string } = {}) {
  const r = await fetch(base + p, { method, headers: { 'X-Vidyenzo': '1', 'X-Forwarded-For': o.ip || '203.0.113.5', Origin: ORIGIN, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(o.cookie ? { Cookie: o.cookie } : {}) }, body: body && JSON.stringify(body) });
  const t = await r.text(); let d: any; try { d = JSON.parse(t); } catch { d = t; }
  const set = r.headers.get('set-cookie') || '';
  return { s: r.status, d, set, cookie: set.split(';')[0], h: r.headers };
}

async function main() {
  const probe = net.createServer(), port = await listen(probe); await new Promise(r => probe.close(r)); base = `http://127.0.0.1:${port}`;
  DB = await newDb(); const mailPort = await listen(smtp), gwPort = await listen(gateway);
  const live = { HTTPS: '1', TRUST_PROXY: '1', WEBAUTHN_ORIGIN: ORIGIN }, mail = { SMTP_URL: `smtp://127.0.0.1:${mailPort}`, MAIL_FROM: 'no-reply@college.example' };

  // Railway: no settings at all, only what Railway itself provides
  const rail = { RAILWAY_ENVIRONMENT_NAME: 'production', DATABASE_URL: await newDb(), HOST: '' };
  let r = await start(rail); const first = (/Sign in as admin with the one-time password: (\S+)/.exec(r.log) || [])[1];
  ok(r.up && first && (await req('/api/public/info')).d.demo === false, 'an empty database online becomes a real institute, not a demo', r.log);
  const ra = await req('/api/login', 'POST', { username: 'admin', password: first }); ok(ra.s === 200 && /Secure/.test(ra.set), 'the first administrator signs in on Railway', ra.d); await stop();
  r = await start(rail); ok(r.up && !/one-time/.test(r.log) && (await req('/api/boot', 'GET', undefined, { cookie: ra.cookie })).s === 200, 'a redeploy keeps the data', r.log); await stop();
  r = await start({ ...rail, DATABASE_URL: ` "${await newDb()}" `, ADMIN_EMAIL: ' "x@y.example" ', INSTITUTE_NAME: '"Quoted"' }); ok(r.up && /as x@y\.example /.test(r.log), 'pasted quotes are ignored', r.log); await stop();
  r = await start({ ...rail, DATABASE_URL: 'postgresql://a:b@127.0.0.1:9/x' }); ok(!r.up && /ECONNREFUSED/.test(r.log), 'a wrong database address stops the start with a reason', r.log);
  // Render: nothing but the database address
  r = await start({ RENDER: 'true', NODE_ENV: 'production', HOST: '', DATABASE_URL: await newDb() });
  ok(r.up && /0\.0\.0\.0/.test(r.log) && /one-time password/.test(r.log) && !/demo/.test(r.log), 'Render needs only the database address', r.log);
  ok(/Secure/.test((await req('/api/login', 'POST', { username: 'admin', password: (/password: (\S+)/.exec(r.log) || [])[1] })).set), 'and sign-in cookies are secure there'); await stop();
  r = await start({ RENDER: 'true', HOST: '', DATABASE_URL: 'x' }); ok(!r.up && /DATABASE_URL/.test(r.log), 'a missing database address is named in the log', r.log);
  const init = spawnSync(process.execPath, [path.join(DIST, 'scripts', 'init.js'), 'admin@college.example', 'Test College'], { env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' });
  const temp = (/one-time password: (\S+)/.exec(init.stdout) || [])[1]; ok(temp, 'the institute is created', init.stderr);

  // Without a mail server, people are told so instead of waiting for a code
  r = await start(live); ok(r.up, 'the server starts with a real institute', r.log);
  const none = await req('/api/otp/send', 'POST', { contact: 'admin@college.example' }), unknown = await req('/api/otp/send', 'POST', { contact: 'nobody@college.example' });
  ok(none.s === 503 && /password/.test(none.d.error) && none.d.error === unknown.d.error, 'missing mail set-up is explained, the same for everyone', none.d);
  await stop();

  r = await start({ ...live, ...mail }); ok(r.up, 'the server starts with a mail server', r.log);
  const hz = await req('/healthz'); ok(hz.d.ok === true && hz.h.get('strict-transport-security'), 'health check and HTTPS-only header');
  const info = (await req('/api/public/info')).d; ok(info.demo === false && info.institute === 'Test College', 'no demo logins are offered', info);
  ok((await req('/api/demo-login', 'POST', { role: 'admin' })).s === 404, 'demo sign-in is off');

  // Administrator: one-time password, then a new one
  let a = await req('/api/login', 'POST', { username: 'admin@college.example', password: temp }); ok(a.s === 200 && /Secure/.test(a.set) && /HttpOnly/.test(a.set), 'password sign-in sets a secure cookie', a.set);
  ok((await req('/api/e/students', 'GET', undefined, { cookie: a.cookie })).s === 403, 'the one-time password must be changed first');
  a = await req('/api/password', 'POST', { current: temp, password: 'a-long-new-password' }, { cookie: a.cookie }); ok(a.s === 200, 'password changed');
  const admin = { cookie: a.cookie }, add = async (e: string, b: any) => { const x = await req('/api/e/' + e, 'POST', b, admin); ok(x.s === 200, 'add ' + e, x.d); return x.d.id; };

  // Attempt limits follow the visitor, not the proxy
  for (let i = 0; i < 7; i++) await req('/api/login', 'POST', { username: 'admin@college.example', password: 'no' }, { ip: `198.51.100.${i}, 203.0.113.66` });
  ok((await req('/api/login', 'POST', { username: 'admin@college.example', password: 'no' }, { ip: '1.2.3.4, 203.0.113.66' })).s === 429, 'a made-up address does not avoid the limit');
  ok((await req('/api/login', 'POST', { username: 'admin@college.example', password: 'a-long-new-password' }, { ip: '203.0.113.7' })).s === 200, 'other visitors are not locked out');

  // A new staff member who was never given the one-time password signs in by email code
  const campus = await add('campuses', { code: 'M', name: 'Main' }), dep = await add('departments', { code: 'D', name: 'Dept', campus_id: campus, status: 'Active' });
  const emp = await add('employees', { name: 'Asha Test', email: 'asha@college.example', phone: '+91 98765 43210', department_id: dep, designation: 'Registrar', kind: 'Non-teaching', joined_on: '2026-01-01', basic_pay: 30000, status: 'Active' });
  const user = await req('/api/action/employee.login', 'POST', { id: emp, role: 'registrar' }, admin); ok(user.s === 200, 'staff login created', user.d);
  const sent = await req('/api/otp/send', 'POST', { contact: 'Asha@college.example' }); ok(sent.s === 200 && !sent.d.dev_code, 'the reply does not contain the code', sent.d);
  const m: string = await until(() => mails.find(x => /asha@college\.example/.test(x))); const code = (/code is (\d{6})/.exec(m || '') || [])[1];
  ok(code && /From: .*Test College.*no-reply@college\.example/.test(m), 'the code arrives by email at once', m);
  const v = await req('/api/otp/verify', 'POST', { contact: 'asha@college.example', code }); ok(v.s === 200, 'the emailed code works', v.d);
  const pin = await req('/api/mpin/set', 'POST', { token: v.d.token, mpin: '2468' }), asha = { cookie: pin.cookie }; ok(pin.s === 200, 'an MPIN is chosen');
  const boot = await req('/api/boot', 'GET', undefined, asha); ok(boot.d.user.mustChange === false, 'a code sign-in does not ask for the one-time password', boot.d.user);
  ok((await req('/api/e/students', 'GET', undefined, asha)).s === 200, 'the portal opens after a code sign-in');
  const pk = await req('/api/webauthn/register/options', 'POST', {}, asha); ok(pk.d.rp?.id === 'erp.college.example', 'fingerprint is tied to the public address', pk.d);

  // The code is never readable in the queue
  const row = await until(async () => (await sql(DB, "SELECT * FROM outbox WHERE status='Sent'"))[0]);
  const queue = (await req('/api/e/outbox', 'GET', undefined, asha)).d; ok(row && queue.total === 1 && !JSON.stringify(queue).includes(code), 'staff can see that a code was sent, but not the code', queue);

  // The administrator has no staff record but can still get a code
  await req('/api/otp/send', 'POST', { contact: 'admin@college.example' }); ok(await until(() => mails.find(x => /To: admin@college\.example/.test(x))), 'the administrator can get a code');
  const n = mails.length; ok((await req('/api/otp/send', 'POST', { contact: 'nobody@college.example' })).s === 404, 'unknown contacts are told so'); await new Promise(z => setTimeout(z, 200)); ok(mails.length === n, 'and no email is sent');

  // Waiting SMS notices do not hold up email
  await sql(DB, "INSERT INTO outbox(channel,recipient,subject,body,status) SELECT 'SMS','9000000000','Notice','Hello','Queued' FROM generate_series(1,50)"); await sql(DB, "INSERT INTO outbox(channel,recipient,subject,body,status) VALUES('Email','notice@college.example','Notice','Hello','Queued')");
  const fl = await req('/api/action/outbox.flush', 'POST', {}, asha); ok(/^1 sent, 0 failed/.test(fl.d.message) && mails.some(x => /notice@college\.example/.test(x)), 'email notices are sent while SMS waits', fl.d);

  // SMS needs a gateway
  const sms = await req('/api/otp/send', 'POST', { contact: '98765 43210' }); ok(sms.s === 503 && /email/.test(sms.d.error), 'without SMS, people are pointed to email', sms.d);
  ok((await req('/api/action/settings.set', 'POST', { gateway_url: `http://127.0.0.1:${gwPort}/send`, gateway_token: 't' }, admin)).s === 200, 'gateway saved');
  await req('/api/otp/send', 'POST', { contact: '98765 43210' }); const p = await until(() => posts[0]); ok(p?.channel === 'SMS' && /\d{6}/.test(p.body), 'the code goes to the SMS gateway', p);

  // A mail failure is recorded and does not stop the server
  mailDown = true; ok((await req('/api/otp/send', 'POST', { contact: 'asha@college.example' })).s === 200, 'a mail failure is not shown to visitors');
  ok(await until(async () => (await sql(DB, "SELECT * FROM outbox WHERE status='Failed'"))[0]), 'a mail failure is recorded');
  ok((await req('/healthz')).s === 200, 'the server keeps running');

  let last: any; for (let i = 0; i < 101; i++) last = await req('/api/otp/send', 'POST', { contact: `x${i}@y.example` }, { ip: '203.0.113.99' }); ok(last.s === 429, 'one connection cannot request codes without end', last.s);

  // The database drops the connection, as cloud databases do when idle
  await sql(DB, 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()'); await new Promise(z => setTimeout(z, 200));
  ok((await req('/api/e/employees', 'GET', undefined, asha)).d.total === 1, 'the server connects again after the database closes the connection');

  // Backup while running, then restore
  const up = await fetch(base + '/api/upload?name=a.txt&visibility=Everyone', { method: 'POST', headers: { 'X-Vidyenzo': '1', Cookie: asha.cookie }, body: Buffer.from([0, 255, 65, 10]) }), upId = ((await up.json()) as any).id;
  const bk = path.join(tmp, 'backups'), run = (keep: string) => spawnSync(process.execPath, [path.join(DIST, 'scripts', 'backup.js'), bk, keep], { env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' });
  const b1 = run('1'); ok(b1.status === 0, 'backup while running', b1.stderr); await new Promise(z => setTimeout(z, 1100)); ok(run('1').status === 0 && fs.readdirSync(bk).length === 1, 'old backups are removed');
  await stop();
  const again = spawnSync(process.execPath, [path.join(DIST, 'scripts', 'restore.js'), path.join(bk, fs.readdirSync(bk)[0])], { env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' }); ok(again.status === 1 && /already has users/.test(again.stderr), 'a restore never overwrites a database in use', again.stderr);
  DB = await newDb(); const rs = spawnSync(process.execPath, [path.join(DIST, 'scripts', 'restore.js'), path.join(bk, fs.readdirSync(bk)[0])], { env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' }); ok(rs.status === 0, 'restore', rs.stderr);
  r = await start({ ...live, ...mail }); ok(r.up && (await req('/api/e/employees', 'GET', undefined, asha)).d.total === 1, 'a restored backup has the data and keeps people signed in');
  ok(Buffer.from(await (await fetch(`${base}/files/${upId}`, { headers: { Cookie: asha.cookie } })).arrayBuffer()).equals(Buffer.from([0, 255, 65, 10])), 'and the uploaded files');
  ok((await req('/api/e/campuses', 'POST', { code: 'N', name: 'North' }, admin)).s === 200, 'and accepts new records');
  await stop();

  // A demo database is refused behind a proxy even though it listens on this computer only
  const demo = await newDb(); r = await start({ DATABASE_URL: demo }); ok(r.up && (await req('/api/public/info')).d.demo === true, 'the local demo still works', r.log); await stop();
  r = await start({ ...live, DATABASE_URL: demo }); ok(!r.up && /demo logins/.test(r.log), 'a demo database is refused online', r.log);
}
main().catch(e => { bad++; console.log(e); }).finally(async () => {
  if (srv) await stop(); await dropAll(); smtp.close(); gateway.close(); gateway.closeAllConnections();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  console.log(`Hosting: ${pass} passed, ${bad} failed`); process.exit(bad || !pass ? 1 : 0);
});
