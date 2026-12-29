'use strict';
/* Vidyenzo: education ERP by Kenzo Infosystems Private Limited. Needs Node.js 24 or newer and no packages. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DATA, all, get, run, val, tx, insert, update, setting, next, today, money } = require('./lib/db');
const { GROUPS, MODULES, ENTITIES, ROLES } = require('./lib/model');
const A = require('./lib/auth');
const { hooks, actions, READS, ASYNC, results, notify } = require('./lib/actions');
const { fail, Fail, access, level } = A;
const printDoc = require('./lib/print');

const PORT = Number(process.env.PORT || 4600), HOST = process.env.HOST || '127.0.0.1';
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
const HTTPS = process.env.HTTPS === '1'; // set when a TLS proxy sits in front, so cookies are marked Secure
const demo = () => setting('demo') === '1';
if (!val('SELECT 1 FROM users')) { console.log('Creating the demo institute...'); require('./lib/seed').seed(); }
if (demo() && !LOOPBACK && process.env.ALLOW_DEMO !== '1') {
  console.error('This database holds demo logins with a published password, so it only runs on this computer.\nCreate a real database with "node scripts/init.js", or set ALLOW_DEMO=1 to accept the risk.'); process.exit(1);
}

/* ---------- Generic data access ---------- */
const labelSql = (ref, idExpr) => `(SELECT ${ENTITIES[ref].title} FROM ${ref} WHERE ${ref}.id=${idExpr})`;
const visible = e => e.fields.filter(f => !f.hidden);
function selectSql(e, where) {
  const cols = ['t.id', ...visible(e).map(f => 't.' + f.name), ...visible(e).filter(f => f.ref).map(f => `${labelSql(f.ref, 't.' + f.name)} AS ${f.name}__label`), ...visible(e).filter(f => f.type === 'file').map(f => `(SELECT name FROM files WHERE files.id=t.${f.name}) AS ${f.name}__label`), `(${e.title.replace(/\b(id)\b/g, 't.id')}) AS _label`, 't.created_at'];
  return `SELECT ${cols.join(',')} FROM ${e.key} t WHERE ${where}`;
}
function list(u, e, q, forExport) {
  const a = access(u, e); if (a.where === null) fail('You do not have access to this.', 403);
  const conds = [], p = [], fields = visible(e);
  const text = String(q.get('q') || '').trim().slice(0, 100);
  if (text) {
    const cs = fields.filter(f => !['bool', 'file', 'money', 'num'].includes(f.type)).map(f => f.ref ? f.name + '__label' : f.name);
    conds.push('(' + cs.map(c => `${c} LIKE ? ESCAPE '\\'`).join(' OR ') + ')'); cs.forEach(() => p.push('%' + text.replace(/[\\%_]/g, '\\$&') + '%'));
  }
  for (const f of fields) if (q.has('f_' + f.name)) { conds.push(f.name + '=?'); p.push(q.get('f_' + f.name)); }
  const w = conds.length ? ' WHERE ' + conds.join(' AND ') : '', base = `FROM (${selectSql(e, a.where)})${w}`;
  const sf = fields.find(f => f.name === q.get('sort'));
  const sort = sf ? (sf.ref ? sf.name + '__label' : sf.name) : e.sort || 'id', desc = sf ? q.get('dir') === 'desc' : e.sort ? !!e.desc : true;
  const size = forExport ? 50000 : Math.min(200, Math.max(1, Number(q.get('size')) || 25)), page = Math.max(1, Number(q.get('page')) || 1);
  return { rows: all(`SELECT * ${base} ORDER BY ${sort} ${desc ? 'DESC' : 'ASC'}, id DESC LIMIT ${size} OFFSET ${forExport ? 0 : (page - 1) * size}`, ...p), total: val(`SELECT count(*) ${base}`, ...p), page, size };
}
const one = (u, e, id) => { const a = access(u, e); return (a.where !== null && get(selectSql(e, `t.id=? AND ${a.where}`), id)) || fail('Not found.', 404); };

function coerce(f, v) {
  if (v === '' || v === null || v === undefined) return null;
  switch (f.type) {
    case 'num': case 'money': { const n = Number(v); if (!Number.isFinite(n)) fail(`${f.label} must be a number.`); if (n < 0) fail(`${f.label} cannot be negative.`); return f.type === 'money' ? money(n) : n; }
    case 'bool': return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v)) || new Date(v).toISOString().slice(0, 10) !== v) fail(`${f.label} must be a valid date.`); return v;
    case 'time': if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(`${f.label} must be a time such as 09:30.`); return v;
    case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(`${f.label} is not a valid email address.`); return String(v).slice(0, 200);
    case 'phone': if (!/^[+\d][\d\s-]{6,17}$/.test(v)) fail(`${f.label} is not a valid phone number.`); return String(v);
    case 'select': if (!f.opts.includes(String(v))) fail(`${f.label}: choose one of the options.`); return String(v);
    case 'role': if (!ROLES[v]) fail('Choose a role.'); return v;
    case 'ref': case 'file': { const n = Number(v), t = f.ref || 'files'; if (!Number.isInteger(n) || !val(`SELECT 1 FROM ${t} WHERE id=?`, n)) fail(`${f.label}: that choice no longer exists.`); return n; }
    default: v = String(v).trim(); if (v.length > (f.type === 'long' ? 10000 : 300)) fail(`${f.label} is too long.`); return v || null;
  }
}
function save(u, e, id, body) {
  const a = access(u, e), old = id ? (one(u, e, id), get(`SELECT * FROM ${e.key} WHERE id=?`, id)) : null;
  const owner = old && e.ownerEdit && old[e.ownerEdit] === u.id;
  if (id ? !(a.full ? a.edit : e.ownerEdit ? owner : a.edit) : !a.create) fail('You do not have permission to do this.', 403);
  const allowed = a.full || owner ? null : id ? a.rule.edit || [] : a.rule.create || [];
  if (old && !a.full && a.rule && a.rule.editWhen) for (const [k, v] of Object.entries(a.rule.editWhen)) if (!v.includes(old[k])) fail('This can no longer be changed.');
  const r = old ? { ...old } : {};
  for (const f of e.fields) {
    if (f.ro || f.hidden) continue;
    if (f.name in body && (!allowed || allowed.includes(f.name))) {
      r[f.name] = coerce(f, body[f.name]);
      // People may only attach files they uploaded, so an attachment cannot expose someone else's file
      if (f.type === 'file' && r[f.name] && r[f.name] !== (old && old[f.name]) && val('SELECT owner_id FROM files WHERE id=?', r[f.name]) !== u.id) fail('Attach a file you uploaded yourself.');
    } else if (!old && f.type === 'select' && !f.req) r[f.name] = f.opts[0];
    else if (!old && f.type === 'bool') r[f.name] = 0;
  }
  if (!old && a.selfOnly && a.rule.own) { r[a.rule.own] = { student_id: u.student_id, employee_id: u.employee_id, assignee_id: u.employee_id }[a.rule.own]; if (!r[a.rule.own]) fail('Your login is not linked to a record.'); }
  for (const f of e.fields) if (f.req && (r[f.name] === null || r[f.name] === undefined)) fail(`${f.label} is required.`);
  if (e.courseScoped) { A.ownCourse(u, r.course_id); if (old) A.ownCourse(u, old.course_id); }
  return tx(() => {
    const h = hooks[e.key] || {};
    if (h.before) h.before(r, old, u);
    delete r.id; delete r.created_at;
    let nid = id;
    if (old) { delete r.created_by; const ch = Object.fromEntries(Object.entries(r).filter(([k, v]) => v !== old[k])); update(e.key, id, ch); A.audit(u, 'update', e.key, id, Object.keys(ch).join(', ')); }
    else { r.created_by = u.id; nid = insert(e.key, r); A.audit(u, 'create', e.key, nid); }
    if (h.after) h.after(nid, r, old, u);
    return nid;
  });
}
function remove(u, e, id) {
  one(u, e, id); const a = access(u, e), old = get(`SELECT * FROM ${e.key} WHERE id=?`, id);
  if (!(a.full && a.del) && !(e.ownerEdit && old[e.ownerEdit] === u.id)) fail('You do not have permission to delete this.', 403);
  if (e.courseScoped) A.ownCourse(u, old.course_id);
  tx(() => { const h = hooks[e.key]; if (h && h.remove) h.remove(old, u); run(`DELETE FROM ${e.key} WHERE id=?`, id); A.audit(u, 'delete', e.key, id); });
  if (e.key === 'files') fs.rm(path.join(DATA, 'uploads', old.stored), { force: true }, () => {});
}
function importRows(u, e, rows) {
  const a = access(u, e); if (!a.full || !a.create) fail('You do not have permission to import here.', 403);
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000) fail('Import between 1 and 2,000 rows at a time.');
  const refs = {};
  return tx(() => { // all or nothing
    rows.forEach((raw, i) => {
      const b = {};
      for (const f of e.fields) {
        const k = Object.keys(raw).find(k => [f.name, f.label.toLowerCase()].includes(k.trim().toLowerCase())); if (!k) continue;
        let v = String(raw[k]).trim(); if (v === '') continue;
        if (f.ref) {
          const m = refs[f.ref] ||= new Map(all(`SELECT id, ${ENTITIES[f.ref].title} l, ${['code', 'roll_no', 'emp_no', 'name'].filter(c => ENTITIES[f.ref].fields.some(x => x.name === c)).map((c, j) => `${c} c${j}`).join(',') || 'NULL c0'} FROM ${f.ref}`).flatMap(r => Object.entries(r).filter(([k, x]) => k !== 'id' && x).map(([, x]) => [String(x).toLowerCase(), r.id])));
          const id = m.get(v.toLowerCase()); if (!id) fail(`Row ${i + 2}: "${v}" was not found for ${f.label}.`); v = id;
        } else if (f.type === 'bool') v = /^(1|yes|true)$/i.test(v);
        b[f.name] = v;
      }
      try { save(u, e, null, b); } catch (x) { const n = friendly(x); fail(`Row ${i + 2}: ${n.message} Nothing was imported.`); }
    });
    return rows.length;
  });
}
function options(u, ref) {
  const e = ENTITIES[ref] || fail('Unknown list.', 404), a = access(u, e);
  let where = a.where; if (where === null || a.selfOnly) { if (e.pub && u.kind !== 'applicant') where = '1=1'; else if (where === null) fail('No access.', 403); }
  const extra = { students: "t.status='Active'", employees: "t.status<>'Left'" }[ref];
  return all(`SELECT t.id, (${e.title.replace(/\b(id)\b/g, 't.id')}) label FROM ${ref} t WHERE ${where}${extra ? ' AND ' + extra : ''} ORDER BY label LIMIT 5000`);
}

/* ---------- Files ---------- */
const MAX = 10 * 1024 * 1024;
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip' };
function saveFile(u, q, buf) {
  if (!buf.length) fail('That file is empty.');
  const name = path.basename(String(q.get('name') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')).slice(0, 150), ext = path.extname(name).slice(1).toLowerCase();
  if (!TYPES[ext]) fail('Allowed files: PDF, images, Office documents, text, CSV and ZIP.');
  // "Linked" files are visible only through the record they are attached to
  const vis = ['Private', 'Staff', 'Everyone'].includes(q.get('visibility')) && u.kind !== 'applicant' ? q.get('visibility') : 'Linked';
  if (vis === 'Everyone' && u.kind !== 'employee') fail('Only staff can share a file with everyone.', 403);
  const stored = crypto.randomUUID(); fs.writeFileSync(path.join(DATA, 'uploads', stored), buf);
  const id = insert('files', { name, folder: String(q.get('folder') || '').slice(0, 100) || null, visibility: vis, size: buf.length, mime: TYPES[ext], owner_id: u.id, stored, created_by: u.id });
  A.audit(u, 'upload', 'files', id, name); return { id, name };
}
function mayReadFile(u, f) {
  if (f.owner_id === u.id || f.visibility === 'Everyone' || (f.visibility === 'Staff' && u.kind === 'employee')) return true;
  if (f.visibility !== 'Linked') return false;
  for (const e of Object.values(ENTITIES)) for (const c of e.fields) if (c.type === 'file') {
    const a = access(u, e); if (a.where !== null && val(`SELECT 1 FROM ${e.key} t WHERE t.${c.name}=? AND ${a.where}`, f.id)) return true;
  }
  return false;
}

/* ---------- Boot payload ---------- */
function boot(u) {
  const ents = {};
  for (const e of Object.values(ENTITIES)) {
    const a = access(u, e); if (a.where === null) continue;
    ents[e.key] = {
      key: e.key, module: e.module, label: e.label, fields: visible(e), selfOnly: !!a.selfOnly, create: !!a.create, edit: !!a.edit, del: !!a.del, ownerEdit: !!e.ownerEdit && !a.full, import: !!(a.full && a.create),
      createFields: a.full ? null : a.rule && a.rule.create, editFields: a.full || e.ownerEdit ? null : a.rule && a.rule.edit, editWhen: a.full ? null : a.rule && a.rule.editWhen,
      actions: e.actions.filter(x => x.name ? level(u, x.module || e.module) >= (x.level || 2) : (x.self && a.where) || level(u, x.module || e.module) >= 1),
    };
  }
  const mods = MODULES.map(m => ({ ...m, level: level(u, m.id), views: m.views.filter(v => A.viewAllowed(u, m, v)), entities: Object.values(ents).filter(e => e.module === m.id).map(e => e.key) })).filter(m => m.views.length || m.entities.length);
  return { user: { id: u.id, name: u.name, username: u.username, role: u.role, roleName: ROLES[u.role], kind: u.kind, student_id: u.student_id, employee_id: u.employee_id, mustChange: !!u.must_change }, groups: GROUPS, modules: mods, entities: ents, roles: ROLES, institute: setting('institute_name'), demo: demo(), unread: val('SELECT count(*) FROM notifications WHERE user_id=? AND seen=0', u.id) };
}

/* ---------- Public application form ---------- */
const applyHits = new Map();
function apply(b, ip) {
  if (setting('admissions_open') !== '1') fail('Admissions are closed at the moment.');
  const h = applyHits.get(ip) || { n: 0, at: Date.now() }; if (Date.now() - h.at > 3600e3) { h.n = 0; h.at = Date.now(); } if (h.n >= 10) fail('Too many applications from this connection. Try again later.', 429);
  A.checkStrength(b.password);
  const e = ENTITIES.applications, r = {};
  for (const n of ['name', 'email', 'phone', 'dob', 'gender', 'category', 'program_id', 'last_score', 'guardian_name', 'address']) { const f = e.fields.find(x => x.name === n); r[n] = coerce(f, b[n]); if ((f.req || n === 'dob') && r[n] === null) fail(`${f.label} is required.`); }
  if (r.last_score > 100) fail('The previous score is a percentage, so it cannot be above 100.');
  if (val("SELECT status FROM programs WHERE id=?", r.program_id) !== 'Active') fail('This program is not taking applications.');
  if (applyHits.size > 10000) applyHits.clear();
  return tx(() => {
    const no = next(`APP-${today().slice(0, 4)}-`), id = A.createUser({ username: r.email, name: r.name, role: 'applicant', password: b.password }).id;
    insert('applications', { ...r, app_no: no, status: 'Submitted', user_id: id }); A.audit(null, 'apply', 'applications', null, no);
    notify(all("SELECT id FROM users WHERE role='registrar' AND active=1").map(x => x.id), 'New application', `${no}: ${r.name}`, '#/m/admission/applications');
    h.n++; applyHits.set(ip, h); return { app_no: no, token: A.startSession(id) };
  });
}

/* ---------- HTTP ---------- */
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'" };
const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => { res.writeHead(status, { ...HEAD, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }); res.end(type.startsWith('application/json') ? JSON.stringify(body) : body); };
const cookie = (t, age) => ({ 'Set-Cookie': `vz=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${HTTPS ? '; Secure' : ''}` });
function readBody(req, max) {
  return new Promise((ok, no) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new Fail(413, `That is too large. The limit is ${Math.round(max / 1048576)} MB.`)); req.pause(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
}
function friendly(e) {
  if (e instanceof Fail) return { status: e.status, message: e.message };
  if (/UNIQUE constraint failed/.test(e.message)) { const cols = e.message.split(': ')[1].split(', ').map(c => c.split('.')[1].replace(/_id$/, '').replace(/_/g, ' ')); return { status: 409, message: `There is already a record with this ${cols.join(' and ')}.` }; }
  if (/FOREIGN KEY constraint failed/.test(e.message)) return { status: 409, message: 'Other records use this one, so it cannot be deleted.' };
  console.error(e); return { status: 500, message: 'Something went wrong on the server. Please try again.' };
}
const csvCell = v => { v = v ?? ''; if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${String(v).replace(/"/g, '""')}"`; };

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), M = req.method, ip = req.socket.remoteAddress;
  const token = (/(?:^|;\s*)vz=([^;]+)/.exec(req.headers.cookie || '') || [])[1];

  if (!/^\/(api|files|print|verify)\//.test(p)) {
    const f = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
  }
  if (p.startsWith('/verify/')) return send(res, 200, printDoc.verify(p.slice(8)), MIME['.html']);
  // Browsers cannot send this header across sites without permission, which blocks forged requests
  if (M !== 'GET' && req.headers['x-vidyenzo'] !== '1') fail('Request refused.', 403);
  const json = async () => { if (!/^application\/json/.test(req.headers['content-type'] || '')) fail('Send JSON.', 415); try { const b = JSON.parse((await readBody(req, 4 * 1048576)).toString() || '{}'); if (b && typeof b === 'object') return b; } catch (e) { if (e instanceof Fail) throw e; } fail('That request could not be read.'); };

  if (p === '/api/public/info') return send(res, 200, { institute: setting('institute_name'), open: setting('admissions_open') === '1', demo: demo() && LOOPBACK, programs: all("SELECT id,code||' · '||name label FROM programs WHERE status='Active' ORDER BY name") });
  if (p === '/api/public/apply' && M === 'POST') { const r = apply(await json(), ip); return send(res, 200, { app_no: r.app_no }, undefined, cookie(r.token, 43200)); }
  if (p === '/api/login' && M === 'POST') { const b = await json(); return send(res, 200, { ok: 1 }, undefined, cookie(A.login(b.username, b.password, ip), 43200)); }
  if (p === '/api/demo-login' && M === 'POST') {
    if (!demo() || !LOOPBACK) fail('Not available.', 404);
    const b = await json(), id = val('SELECT min(id) FROM users WHERE role=? AND active=1', b.role) || fail('No demo login for this role.');
    return send(res, 200, { ok: 1 }, undefined, cookie(A.startSession(id), 43200));
  }
  if (p === '/api/logout' && M === 'POST') { A.logout(token); return send(res, 200, {}, undefined, cookie('', 0)); }

  const u = A.userFrom(token); if (!u) fail('Please sign in.', 401);
  if (p === '/api/password' && M === 'POST') {
    const b = await json(); if (!A.check(b.current, val('SELECT hash FROM credentials WHERE user_id=?', u.id))) fail('Your current password is not correct.');
    A.checkStrength(b.password); if (b.password === b.current) fail('Choose a different password.'); A.setPassword(u.id, b.password, false); A.audit(u, 'change password', 'users', u.id);
    return send(res, 200, { message: 'Password changed.' }, undefined, cookie(A.startSession(u.id), 43200));
  }
  if (p === '/api/boot') return send(res, 200, boot(u));
  if (u.must_change) fail('Set a new password first.', 403);

  let m;
  if ((m = /^\/api\/action\/([\w.]+)$/.exec(p)) && M === 'POST') {
    const name = m[1], b = await json(); if (!Object.hasOwn(actions, name)) fail('Unknown action.', 404);
    const r = ASYNC.has(name) ? await actions[name](b, u) : tx(() => { const r = actions[name](b, u); if (!READS.has(name)) A.audit(r && r.noAudit ? { username: 'anonymous' } : u, name, null, r && r.noAudit ? null : Number(b.id) || null, r && r.noAudit ? '' : r && r.message); return r; });
    return send(res, 200, r || {});
  }
  if ((m = /^\/api\/options\/(\w+)$/.exec(p))) return send(res, 200, options(u, m[1]));
  if (p === '/api/upload' && M === 'POST') return send(res, 200, saveFile(u, url.searchParams, await readBody(req, MAX)));
  if ((m = /^\/files\/(\d+)$/.exec(p))) {
    const f = get('SELECT * FROM files WHERE id=?', m[1]); if (!f || !mayReadFile(u, f)) fail('That file was not found.', 404);
    const disk = path.join(DATA, 'uploads', f.stored); if (!fs.existsSync(disk)) fail('That file is missing from storage.', 404);
    res.writeHead(200, { ...HEAD, 'Content-Type': f.mime, 'Content-Length': f.size, 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    return fs.createReadStream(disk).pipe(res);
  }
  if ((m = /^\/print\/(\w+)\/(\d+)$/.exec(p))) return send(res, 200, printDoc.render(u, m[1], Number(m[2])), MIME['.html']);
  if (p === '/api/tally.xml') { A.need(u, 'accounting', 1); return send(res, 200, printDoc.tally(url.searchParams.get('from'), url.searchParams.get('to')), 'application/xml; charset=utf-8', { 'Content-Disposition': 'attachment; filename="vidyenzo-tally.xml"' }); }

  if ((m = /^\/api\/e\/(\w+?)(\.csv|\/import|\/(\d+))?$/.exec(p))) {
    const e = Object.hasOwn(ENTITIES, m[1]) ? ENTITIES[m[1]] : fail('Unknown record type.', 404), id = m[3] && Number(m[3]);
    if (m[2] === '.csv') {
      const fs_ = visible(e), r = list(u, e, url.searchParams, true).rows; A.audit(u, 'export', e.key, null, `${r.length} rows`);
      return send(res, 200, '\ufeff' + [fs_.map(f => csvCell(f.label)).join(','), ...r.map(x => fs_.map(f => csvCell(f.ref || f.type === 'file' ? x[f.name + '__label'] : x[f.name])).join(','))].join('\r\n'), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${e.key}.csv"` });
    }
    if (m[2] === '/import' && M === 'POST') return send(res, 200, { message: `${importRows(u, e, (await json()).rows)} rows imported.` });
    if (M === 'GET') return send(res, 200, id ? one(u, e, id) : list(u, e, url.searchParams));
    if (M === 'POST' && !id) return send(res, 200, { id: save(u, e, null, await json()) });
    if (M === 'PUT' && id) return send(res, 200, { id: save(u, e, id, await json()) });
    if (M === 'DELETE' && id) { remove(u, e, id); return send(res, 200, {}); }
  }
  fail('Not found.', 404);
}

const server = http.createServer((req, res) => handle(req, res).catch(e => {
  const f = friendly(e); if (res.headersSent) return res.destroy();
  if (/^\/(print|files)\//.test(req.url)) send(res, f.status, f.message, 'text/plain; charset=utf-8'); else send(res, f.status, { error: f.message }, undefined, f.status === 413 ? { Connection: 'close' } : {});
}));
server.listen(PORT, HOST, () => console.log(`Vidyenzo is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
