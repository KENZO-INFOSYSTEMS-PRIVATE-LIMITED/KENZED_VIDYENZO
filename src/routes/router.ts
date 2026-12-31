import { LOCAL, RAILWAY, TRUST_PROXY, MAX_UPLOAD_BYTES, STATIC_MIME } from '../config';
import { all, val, tx, setting } from '../core/db';
import { ENTITIES } from '../domain/model';
import * as A from '../core/auth';
import * as PK from '../core/passkeys';
import * as TOTP from '../core/totp';
import { fail } from '../core/errors';
import { send, cookie, readBody, readJson, csvCell, serveStatic } from '../core/http';
import { visible, list, one, save, remove, importRows, options } from '../core/repository';
import { saveFile, serveFile } from '../core/files';
import { actions, READS, ASYNC } from '../domain/actions';
import * as printDoc from '../services/print';
import { canSend, sendCode } from '../services/integrations';
import { apply } from './public';
import { buildBoot } from './boot';

const isDemo = () => setting('demo') === '1';

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const M = req.method;
  // Railway's proxy puts the visitor's address in X-Real-IP. Elsewhere, only the last X-Forwarded-For entry is added by our own proxy; anything before it can be made up.
  const ip = (RAILWAY && String(req.headers['x-real-ip'] || '')) || (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  const token = (/(?:^|;\s*)vz=([^;]+)/.exec(req.headers.cookie || '') || [])[1];

  if (p === '/healthz') return send(res, 200, { ok: !!val('SELECT 1') });
  if (!/^\/(api|files|print|verify)\//.test(p)) return serveStatic(res, p);
  if (p.startsWith('/verify/')) return send(res, 200, printDoc.verify(p.slice(8)), STATIC_MIME['.html']);

  // Browsers cannot send this header across sites without permission, which blocks forged requests
  if (M !== 'GET' && req.headers['x-vidyenzo'] !== '1') fail('Request refused.', 403);

  if (p === '/api/public/info') {
    return send(res, 200, {
      institute: setting('institute_name'),
      open: setting('admissions_open') === '1',
      demo: isDemo() && LOCAL,
      programs: all("SELECT id,code||' · '||name label FROM programs WHERE status='Active' ORDER BY name"),
    });
  }
  if (p === '/api/public/apply' && M === 'POST') {
    const r = apply(await readJson(req), ip);
    return send(res, 200, { app_no: r.app_no }, undefined, cookie(r.token, 43200));
  }
  if (p === '/api/otp/send' && M === 'POST') {
    const b = await readJson(req);
    const demo = isDemo() && LOCAL, channel = String(b.contact || '').includes('@') ? 'Email' : 'SMS';
    // Said before looking anyone up, so it does not reveal who has an account
    if (!demo && !canSend(channel)) fail(`Codes by ${channel === 'Email' ? 'email' : 'SMS'} are not available yet. ${channel === 'SMS' && canSend('Email') ? 'Use your email ID' : 'Sign in with your password'} instead.`, 503);
    const r = A.sendOtp(b.contact, ip);
    // Not awaited: waiting would make known contacts answer more slowly than unknown ones
    if (r.code && canSend(channel)) void sendCode(r);
    // Local demo only: show the code on screen so the flow can be tried without an email/SMS gateway
    return send(res, 200, demo && r.code ? { sent: 1, dev_code: r.code } : { sent: 1 });
  }
  if (p === '/api/otp/verify' && M === 'POST') {
    const b = await readJson(req);
    const r = A.verifyOtp(b.contact, b.code, !!b.reset);
    const s = A.step(r.token);
    return send(res, 200, { ...r, totp: TOTP.totpState(s.user_id) });
  }
  if (p === '/api/mpin/set' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(A.setMpin(b.token, b.mpin), 43200));
  }
  if (p === '/api/totp/setup' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, await TOTP.setupTotp(b.token));
  }
  if (p === '/api/totp/confirm' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(TOTP.confirmTotp(b.token, b.code), 43200));
  }
  if (p === '/api/totp/login' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(TOTP.loginTotp(b.token, b.code), 43200));
  }
  if (p === '/api/mpin/login' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(A.loginMpin(b.token, b.mpin), 43200));
  }
  if (p === '/api/webauthn/login/options' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, await PK.loginOptions(b.token, PK.rpFrom(req.headers.origin)));
  }
  if (p === '/api/webauthn/login/verify' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(await PK.loginVerify(b.token, b.response, PK.rpFrom(req.headers.origin)), 43200));
  }
  if (p === '/api/login' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, { ok: 1 }, undefined, cookie(A.login(b.username, b.password, ip), 43200));
  }
  if (p === '/api/demo-login' && M === 'POST') {
    if (!isDemo() || !LOCAL) fail('Not available.', 404);
    const b = await readJson(req);
    const id = val('SELECT min(id) FROM users WHERE role=? AND active=1', b.role) || fail('No demo login for this role.');
    return send(res, 200, { ok: 1 }, undefined, cookie(A.startSession(id), 43200));
  }
  if (p === '/api/logout' && M === 'POST') {
    A.logout(token);
    return send(res, 200, {}, undefined, cookie('', 0));
  }

  const u = A.userFrom(token);
  if (!u) fail('Please sign in.', 401);

  if (p === '/api/password' && M === 'POST') {
    const b = await readJson(req);
    if (!A.check(b.current, val('SELECT hash FROM credentials WHERE user_id=?', u.id))) fail('Your current password is not correct.');
    A.checkStrength(b.password);
    if (b.password === b.current) fail('Choose a different password.');
    A.setPassword(u.id, b.password, false);
    A.audit(u, 'change password', 'users', u.id);
    return send(res, 200, { message: 'Password changed.' }, undefined, cookie(A.startSession(u.id), 43200));
  }
  if (p === '/api/boot') return send(res, 200, buildBoot(u, isDemo()));
  if (u.must_change) fail('Set a new password first.', 403);
  if (p === '/api/webauthn/register/options' && M === 'POST') return send(res, 200, await PK.registerOptions(u, PK.rpFrom(req.headers.origin)));
  if (p === '/api/webauthn/register/verify' && M === 'POST') {
    const b = await readJson(req);
    return send(res, 200, await PK.registerVerify(u, b.response, PK.rpFrom(req.headers.origin)));
  }

  let m;
  if ((m = /^\/api\/action\/([\w.]+)$/.exec(p)) && M === 'POST') {
    const name = m[1];
    const b = await readJson(req);
    if (!Object.hasOwn(actions, name)) fail('Unknown action.', 404);
    const r = ASYNC.has(name)
      ? await actions[name](b, u)
      : tx(() => {
          const r = actions[name](b, u);
          if (!READS.has(name)) {
            A.audit(r && r.noAudit ? { username: 'anonymous' } : u, name, null, r && r.noAudit ? null : Number(b.id) || null, r && r.noAudit ? '' : r && r.message);
          }
          return r;
        });
    return send(res, 200, r || {});
  }
  if ((m = /^\/api\/options\/(\w+)$/.exec(p))) return send(res, 200, options(u, m[1]));
  if (p === '/api/upload' && M === 'POST') return send(res, 200, saveFile(u, url.searchParams, await readBody(req, MAX_UPLOAD_BYTES)));
  if ((m = /^\/files\/(\d+)$/.exec(p))) return serveFile(res, u, m[1]);
  if ((m = /^\/print\/(\w+)\/(\d+)$/.exec(p))) return send(res, 200, printDoc.render(u, m[1], Number(m[2])), STATIC_MIME['.html']);
  if (p === '/api/tally.xml') {
    A.need(u, 'accounting', 1);
    return send(res, 200, printDoc.tally(url.searchParams.get('from'), url.searchParams.get('to')), 'application/xml; charset=utf-8', { 'Content-Disposition': 'attachment; filename="vidyenzo-tally.xml"' });
  }

  if ((m = /^\/api\/e\/(\w+?)(\.csv|\/import|\/(\d+))?$/.exec(p))) {
    const e = Object.hasOwn(ENTITIES, m[1]) ? ENTITIES[m[1]] : fail('Unknown record type.', 404);
    const id = m[3] && Number(m[3]);
    if (m[2] === '.csv') {
      const fs_ = visible(e);
      const r = list(u, e, url.searchParams, true).rows;
      A.audit(u, 'export', e.key, null, `${r.length} rows`);
      const body = '\ufeff' + [
        fs_.map(f => csvCell(f.label)).join(','),
        ...r.map(x => fs_.map(f => csvCell(f.ref || f.type === 'file' ? x[f.name + '__label'] : x[f.name])).join(',')),
      ].join('\r\n');
      return send(res, 200, body, 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${e.key}.csv"` });
    }
    if (m[2] === '/import' && M === 'POST') return send(res, 200, { message: `${importRows(u, e, (await readJson(req)).rows)} rows imported.` });
    if (M === 'GET') return send(res, 200, id ? one(u, e, id) : list(u, e, url.searchParams));
    if (M === 'POST' && !id) return send(res, 200, { id: save(u, e, null, await readJson(req)) });
    if (M === 'PUT' && id) return send(res, 200, { id: save(u, e, id, await readJson(req)) });
    if (M === 'DELETE' && id) { remove(u, e, id); return send(res, 200, {}); }
  }
  fail('Not found.', 404);
}

export { handle };
