/* End-to-end checks against a real server on a throwaway database. Run: npm test */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import path from 'node:path';
import http from 'node:http';
import { newDb, dropAll } from './testdb';
const PORT = 4699, BASE = `http://127.0.0.1:${PORT}`;
import { MODULES } from '../src/domain/model';
let pass = 0, bad = 0;
const ok = (c: any, name: string, info?: any) => { if (c) pass++; else { bad++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } };
class Client {
  c: any;
  me: any;
  async req(p: string, method = 'GET', body?: any): Promise<any> {
    const raw = body instanceof Uint8Array;
    const r = await fetch(BASE + p, { method, headers: { 'X-Vidyenzo': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(this.c ? { Cookie: this.c } : {}) }, body: raw ? body : body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) this.c = sc.split(';')[0];
    const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d };
  }
  get(e: string, q = ''): Promise<any> { return this.req(`/api/e/${e}${q}`); }
  add(e, b) { return this.req(`/api/e/${e}`, 'POST', b); }
  put(e, id, b) { return this.req(`/api/e/${e}/${id}`, 'PUT', b); }
  act(n, b = {}) { return this.req('/api/action/' + n, 'POST', b); }
}
const as = async role => { const c = new Client(), r = await c.req('/api/demo-login', 'POST', { role }); ok(r.s === 200, 'login ' + role, r.d); c.me = (await c.req('/api/boot')).d; return c; };
const D = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const yes = (r: any, n: string) => { ok(r.s === 200, n, r.d); return r.d; };
const no = (r: any, n: string, s?: any) => ok(s ? r.s === s : r.s >= 400 && r.s < 500, n + ' should be refused', r);
const rawGet = (p: string): Promise<any> => new Promise(done => http.get({ host: '127.0.0.1', port: PORT, path: p }, r => { let t = ''; r.on('data', d => t += d); r.on('end', () => done({ s: r.statusCode, t })); }));

/* A software stand-in for a phone's fingerprint: builds the same responses a browser would send */
function cbor(v: any): Buffer {
  const head = (major: number, n: number) => {
    if (n < 24) return Buffer.from([major << 5 | n]);
    if (n < 0x100) return Buffer.from([major << 5 | 24, n]);
    if (n < 0x10000) return Buffer.from([major << 5 | 25, n >> 8, n & 255]);
    const b = Buffer.alloc(5); b[0] = major << 5 | 26; b.writeUInt32BE(n, 1); return b;
  };
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, b.length), b]); }
  if (v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(cbor)]);
  const entries = v instanceof Map ? [...v] : Object.entries(v);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}
const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest();
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function authData(rpID: string, flags: number, counter: number, extra: Buffer = Buffer.alloc(0)) {
  return Buffer.concat([sha256(Buffer.from(rpID)), Buffer.from([flags]), u32(counter), extra]);
}
function publicCose(pub: crypto.KeyObject) {
  const jwk = pub.export({ format: 'jwk' }) as any;
  return cbor(new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
}
function makeRegistration(opts: any, origin: string, credId: string, pub: crypto.KeyObject) {
  const idBuf = Buffer.from(credId, 'base64url');
  const len = Buffer.alloc(2); len.writeUInt16BE(idBuf.length);
  const cred = Buffer.concat([Buffer.alloc(16), len, idBuf, publicCose(pub)]);
  const att = cbor({ fmt: 'none', attStmt: {}, authData: authData(new URL(origin).hostname, 0x45, 0, cred) });
  const cdj = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: opts.challenge, origin, crossOrigin: false }));
  return { id: credId, rawId: credId, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
    response: { clientDataJSON: cdj.toString('base64url'), attestationObject: att.toString('base64url'), transports: ['internal'] } };
}
function makeAssertion(opts: any, origin: string, credId: string, priv: crypto.KeyObject) {
  const ad = authData(new URL(origin).hostname, 0x05, 1);
  const cdj = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: opts.challenge, origin, crossOrigin: false }));
  const sig = crypto.sign('sha256', Buffer.concat([ad, sha256(cdj)]), priv);
  return { id: credId, rawId: credId, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
    response: { clientDataJSON: cdj.toString('base64url'), authenticatorData: ad.toString('base64url'), signature: sig.toString('base64url') } };
}

/* Fingerprint sign-in: setup, sign-in, and refusals for replayed and forged responses */
async function passkeyTests(origin: string) {
  const who = 'rohan.mehta@sarayu.example';
  const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const credId = crypto.randomBytes(16).toString('base64url');
  const c = new Client();
  const s = yes(await c.req('/api/otp/send', 'POST', { contact: who }), 'a code is sent for fingerprint setup');
  const g = yes(await c.req('/api/otp/verify', 'POST', { contact: who, code: s.dev_code }), 'the code is accepted');
  yes(await c.req('/api/mpin/set', 'POST', { token: g.token, mpin: '1357' }), 'an MPIN is created first');
  const ro = yes(await c.req('/api/webauthn/register/options', 'POST', {}), 'fingerprint setup starts after sign-in');
  yes(await c.req('/api/webauthn/register/verify', 'POST', { response: makeRegistration(ro, origin, credId, kp.publicKey) }), 'this phone is registered');

  const c2 = new Client();
  const s2 = yes(await c2.req('/api/otp/send', 'POST', { contact: who }), 'a second code is sent');
  const g2 = yes(await c2.req('/api/otp/verify', 'POST', { contact: who, code: s2.dev_code }), 'the second code is accepted');
  ok(g2.fingerprint === true, 'the sign-in step offers fingerprint');
  const lo = yes(await c2.req('/api/webauthn/login/options', 'POST', { token: g2.token }), 'fingerprint sign-in starts');
  const assertion = makeAssertion(lo, origin, credId, kp.privateKey);
  yes(await c2.req('/api/webauthn/login/verify', 'POST', { token: g2.token, response: assertion }), 'fingerprint signs in');
  ok((await c2.req('/api/boot')).s === 200, 'the session works after fingerprint sign-in');

  // The same response cannot be replayed: its challenge was used up
  const c3 = new Client();
  const s3 = yes(await c3.req('/api/otp/send', 'POST', { contact: who }), 'a third code is sent');
  const g3 = yes(await c3.req('/api/otp/verify', 'POST', { contact: who, code: s3.dev_code }), 'the third code is accepted');
  yes(await c3.req('/api/webauthn/login/options', 'POST', { token: g3.token }), 'a fresh challenge is issued');
  no(await c3.req('/api/webauthn/login/verify', 'POST', { token: g3.token, response: assertion }), 'an old fingerprint response is refused');

  // A signature from a different key is refused
  const c4 = new Client();
  const s4 = yes(await c4.req('/api/otp/send', 'POST', { contact: who }), 'a fourth code is sent');
  const g4 = yes(await c4.req('/api/otp/verify', 'POST', { contact: who, code: s4.dev_code }), 'the fourth code is accepted');
  const lo4 = yes(await c4.req('/api/webauthn/login/options', 'POST', { token: g4.token }), 'another challenge is issued');
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  no(await c4.req('/api/webauthn/login/verify', 'POST', { token: g4.token, response: makeAssertion(lo4, origin, credId, other.privateKey) }), 'a signature from another key is refused');
}

/* Authenticator app codes (laptop sign-in): setup from the QR secret, sign-in, and refusals */
function base32Decode(t: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const out: number[] = [];
  for (const c of t) { const i = A.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpAt(secret: string, step: number): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(c).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, '0');
}
async function totpTests() {
  // A phone number has its own send limit, so these tests do not use up the email limit of the passkey tests
  const who = '+91 90000 10001';
  const now = () => Math.floor(Date.now() / 1000 / 30);
  const c = new Client();
  const s1 = yes(await c.req('/api/otp/send', 'POST', { contact: who }), 'a code is sent for the authenticator test');
  const g1 = yes(await c.req('/api/otp/verify', 'POST', { contact: who, code: s1.dev_code }), 'the code is accepted for the authenticator test');
  ok(g1.totp === false, 'a user without an authenticator is offered setup');
  const setup = yes(await c.req('/api/totp/setup', 'POST', { token: g1.token }), 'the authenticator setup starts');
  ok(/^data:image\/png;base64,/.test(setup.qr), 'setup returns a QR image');
  ok(setup.otpauth.startsWith('otpauth://totp/') && setup.otpauth.includes('secret=' + setup.secret), 'the QR carries the secret');
  no(await c.req('/api/totp/confirm', 'POST', { token: g1.token, code: '000000' }), 'a wrong first code is refused');
  yes(await c.req('/api/totp/confirm', 'POST', { token: g1.token, code: totpAt(setup.secret, now()) }), 'the first app code confirms setup and signs in');
  ok((await c.req('/api/boot')).s === 200, 'the session works after authenticator setup');

  const c2 = new Client();
  const s2 = yes(await c2.req('/api/otp/send', 'POST', { contact: who }), 'a second code is sent');
  const g2 = yes(await c2.req('/api/otp/verify', 'POST', { contact: who, code: s2.dev_code }), 'the second code is accepted');
  ok(g2.totp === true, 'a set-up user is asked for the app code');
  const used = now();
  no(await c2.req('/api/totp/login', 'POST', { token: g2.token, code: totpAt(setup.secret, used + 5) }), 'a code outside the time window is refused');
  no(await c2.req('/api/totp/login', 'POST', { token: g2.token, code: '123456' }), 'a wrong app code is refused');
  // Pick a step that has not been used yet: the current one if the setup used an earlier step, else the next
  const target = now() > used ? now() : now() + 1;
  yes(await c2.req('/api/totp/login', 'POST', { token: g2.token, code: totpAt(setup.secret, target) }), 'the app code signs in');

  const c3 = new Client();
  const s3 = yes(await c3.req('/api/otp/send', 'POST', { contact: who }), 'a third code is sent');
  const g3 = yes(await c3.req('/api/otp/verify', 'POST', { contact: who, code: s3.dev_code }), 'the third code is accepted');
  no(await c3.req('/api/totp/login', 'POST', { token: g3.token, code: totpAt(setup.secret, target) }), 'a used app code cannot be reused');
}

/* Sign-in with a one-time code, then an MPIN */
async function otpTests() {
  const c = new Client(), who = 'maya.gupta@student.example';
  no(await c.req('/api/otp/send', 'POST', { contact: 'nobody@nowhere.example' }), 'an unknown contact is refused with a clear message');
  no(await c.req('/api/otp/send', 'POST', { contact: 'not an email' }), 'a bad contact is refused');
  const sent = yes(await c.req('/api/otp/send', 'POST', { contact: who }), 'a code can be requested');
  no(await c.req('/api/otp/verify', 'POST', { contact: who, code: sent.dev_code === '000000' ? '111111' : '000000' }), 'a wrong code is refused');
  const got = yes(await c.req('/api/otp/verify', 'POST', { contact: who, code: sent.dev_code }), 'the right code is accepted');
  ok(got.mpin === false, 'a first sign-in asks for a new MPIN');
  no(await c.req('/api/mpin/set', 'POST', { token: got.token, mpin: '12' }), 'a short MPIN is refused');
  yes(await c.req('/api/mpin/set', 'POST', { token: got.token, mpin: '4321' }), 'an MPIN is saved and signs in');
  ok((await c.req('/api/boot')).s === 200, 'the session works after MPIN sign-in');
  const c2 = new Client();
  const s2 = yes(await c2.req('/api/otp/send', 'POST', { contact: who }), 'a second code can be requested');
  const g2 = yes(await c2.req('/api/otp/verify', 'POST', { contact: who, code: s2.dev_code }), 'the second code is accepted');
  ok(g2.mpin === true, 'a returning user is asked for the MPIN');
  no(await c2.req('/api/mpin/login', 'POST', { token: g2.token, mpin: '0000' }), 'a wrong MPIN is refused');
  yes(await c2.req('/api/mpin/login', 'POST', { token: g2.token, mpin: '4321' }), 'the right MPIN signs in');
  no(await c2.req('/api/otp/verify', 'POST', { contact: who, code: s2.dev_code }), 'a used code cannot be used again');
}

async function main() {
  const anon = new Client(), roles = ['admin', 'principal', 'registrar', 'accounts', 'faculty', 'hr', 'librarian', 'warden', 'medical', 'placement', 'frontdesk', 'student', 'applicant'], U: any = {};
  for (const r of roles) U[r] = await as(r);
  const { admin, registrar, accounts, faculty, hr, librarian, warden, medical, placement, frontdesk, student, applicant, principal } = U;

  // Every module and table opens for each role that has it in the menu
  ok(MODULES.length === 45 && admin.me.modules.length === 45, 'administrator sees all 45 modules', admin.me.modules.length);
  for (const r of roles) for (const k of Object.keys(U[r].me.entities)) { for (const q of ['', '?q=a&size=5']) { const x = await U[r].get(k, q); ok(x.s === 200, `${r} opens ${k}`, x.d); } }
  ok(String((await admin.req('/api/e/students.csv')).d).includes('Roll no'), 'CSV export');

  // Access control
  no(await anon.get('students'), 'anonymous read', 401);
  no(await student.get('students', '/2'), 'student reads another student', 404);
  no(await student.get('employees'), 'student reads staff', 403);
  no(await student.get('medical_visits', '/1'), 'student reads another clinic visit');
  no(await principal.get('medical_visits'), 'principal reads clinic visits', 403);
  no(await principal.add('students', { name: 'x' }), 'principal writes', 403);
  no(await faculty.get('payslips', '/1'), 'faculty reads another payslip');
  no(await student.act('fees.pay', { id: 1, amount: 1, mode: 'Cash' }), 'student records a payment', 403);
  no(await faculty.act('user.reset', { id: 1 }), 'faculty resets a password', 403);
  no(await registrar.act('settings.set', { fine_per_day: 1 }), 'registrar changes settings', 403);
  no(await applicant.act('dashboard'), 'applicant opens the dashboard', 403);
  no(await applicant.act('analytics'), 'applicant opens analytics', 403);
  ok((await student.get('invoices')).d.rows.every(r => r.student_id === student.me.user.student_id), 'student sees only own invoices');
  no(await student.act('portal.student', { student_id: 5 }).then(r => r.d.student && r.d.student.id === student.me.user.student_id ? { s: 403 } : r), 'student portal for another id');
  const forged = await fetch(BASE + '/api/e/tasks', { method: 'POST', headers: { Cookie: admin.c, 'Content-Type': 'application/json' }, body: '{}' });
  ok(forged.status === 403, 'forged cross-site request is refused');
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/..%5cserver.js', '/%2e%2e%5cdata%5cvidyenzo.db', '/data/vidyenzo.db']) { const r = await rawGet(p); ok(r.s === 404, 'path traversal ' + p, r.s); }
  const users = (await admin.get('users', '?size=200')).d.rows;
  ok(users.length > 30 && !JSON.stringify(users).includes('hash'), 'password hashes never leave the server');

  // Setup, users, permissions
  yes(await admin.act('settings.set', { fine_per_day: 3, koha_password: 'k' }), 'save settings');
  ok((await admin.act('settings.get')).d.koha_password !== 'k', 'secrets are masked');
  yes(await admin.act('roles.set', { role: 'librarian', module: 'events', level: 1 }), 'change a permission');
  no(await admin.act('roles.set', { role: 'toString', module: 'events', level: 1 }), 'reject inherited role names');
  no(await librarian.add('events', { title: 'x', starts_on: D(1) }), 'view-only role writes', 403);
  no(await admin.act('roles.set', { role: 'student', module: 'fees', level: 2 }), 'raising student permissions');
  no(await admin.put('users', admin.me.user.id, { active: false }), 'administrator locks themselves out');
  yes(await admin.add('rooms', { name: 'Test room', kind: 'Lab', capacity: 20 }), 'add a room');
  no(await admin.add('rooms', { name: 'test ROOM' }), 'duplicate room', 409);
  no(await admin.add('rooms', { capacity: 5 }), 'missing name');
  no(await admin.add('rooms', { name: 'Q', capacity: 'abc' }), 'text in a number');
  no(await admin.req('/api/e/programs/1', 'DELETE'), 'deleting a program in use', 409);
  yes(await admin.req('/api/e/departments/import', 'POST', { rows: [{ Code: 'LAW', Name: 'Law', Campus: 'Main campus' }] }), 'CSV import with a linked record');
  const before = (await admin.get('departments')).d.total;
  no(await admin.req('/api/e/departments/import', 'POST', { rows: [{ Code: 'ZZ1', Name: 'Zed' }, { Code: 'LAW', Name: 'Law' }] }), 'import with one bad row');
  ok((await admin.get('departments')).d.total === before, 'failed import leaves nothing behind');

  // Admissions: public form, review, admit, first login
  const ap = new Client(), form = { name: 'Test Applicant', email: 'new@applicant.example', phone: '+91 90000 99999', dob: '2007-02-03', gender: 'Female', category: 'General', program_id: 1, last_score: 88, password: 'long-enough-1' };
  no(await ap.req('/api/public/apply', 'POST', { ...form, password: 'short' }), 'weak password');
  no(await ap.req('/api/public/apply', 'POST', { ...form, dob: '2007-02-31' }), 'impossible date');
  yes(await ap.req('/api/public/apply', 'POST', form), 'public application');
  no(await new Client().req('/api/public/apply', 'POST', form), 'second application with the same email');
  const app = (await ap.act('portal.applicant')).d, up = yes(await ap.req('/api/upload?name=marks.pdf', 'POST', new Uint8Array([37, 80, 68, 70])), 'applicant uploads a file');
  yes(await ap.put('applications', app.id, { document_id: up.id, address: 'New address', entrance_score: 99 }), 'applicant edits own form');
  ok((await registrar.get('applications', '/' + app.id)).d.entrance_score === null, 'applicant cannot set own entrance score');
  ok((await registrar.req('/files/' + up.id)).s === 200, 'registrar opens the attachment');
  no(await student.req('/files/' + up.id), 'student opens the attachment', 404);
  no(await ap.req('/api/upload?name=x.html', 'POST', new Uint8Array([1])), 'HTML upload');
  no(await registrar.act('application.admit', { id: app.id, batch_id: 1 }), 'admitting before an offer');
  for (const stage of ['Under review', 'Shortlisted', 'Offered']) yes(await registrar.act('application.move', { id: app.id, stage }), 'stage ' + stage);
  no(await ap.put('applications', app.id, { address: 'x' }), 'editing after review starts');
  no(await registrar.act('application.admit', { id: app.id, batch_id: 2 }), 'admitting to the wrong program');
  const adm = yes(await registrar.act('application.admit', { id: app.id, batch_id: 1 }), 'admit'), st = new Client();
  yes(await st.req('/api/login', 'POST', adm.credentials), 'new student signs in');
  no(await st.get('invoices'), 'using the app before changing the password', 403);
  yes(await st.req('/api/password', 'POST', { current: adm.credentials.password, password: 'my-new-pass-9' }), 'choose a password');
  ok((await st.get('invoices')).d.total === 1, 'first invoice exists');
  no(await ap.req('/api/boot'), 'old applicant login', 401);
  const stId = (await st.req('/api/boot')).d.user.student_id;
  const enq = yes(await frontdesk.add('enquiries', { name: 'Lead', phone: '+91 9000000001', email: 'lead@x.example', program_id: 3, source: 'Campaign' }), 'enquiry');
  yes(await registrar.act('enquiry.convert', { id: enq.id }), 'convert enquiry');
  no(await registrar.act('enquiry.convert', { id: enq.id }), 'converting twice');
  yes(await registrar.act('campaign.launch', { id: 1 }), 'launch campaign'); yes(await registrar.act('campaign.report', { id: 1 }), 'campaign report');

  // Timetable, attendance, assignments, exams, OBE
  const slot = (await admin.get('timetable_slots')).d.rows[0];
  no(await registrar.add('timetable_slots', Object.fromEntries(['batch_id', 'course_id', 'faculty_id', 'room_id', 'day', 'start_time', 'end_time'].map(k => [k, slot[k]]))), 'timetable clash');
  const fc = (await faculty.act('portal.faculty')).d.courses.map(c => c.id), other = (await admin.get('courses', '?size=100')).d.rows.find(c => !fc.includes(c.id)).id;
  const sh = yes(await faculty.act('attendance.sheet', { course_id: fc[0], date: D(0) }), 'attendance sheet');
  no(await faculty.act('attendance.sheet', { course_id: fc[0], date: '2025-02-31' }), 'reject impossible attendance date');
  yes(await faculty.act('attendance.save', { course_id: fc[0], date: D(0), rows: sh.rows.map((r, i) => ({ id: r.id, status: i ? 'Present' : 'Absent' })) }), 'save attendance');
  no(await faculty.act('attendance.save', { course_id: fc[0], date: D(3), rows: [] }), 'future attendance');
  no(await faculty.act('attendance.sheet', { course_id: other, date: D(0) }), 'attendance for another course', 403);
  yes(await registrar.act('attendance.summary'), 'shortage report');
  const cs301 = (await admin.get('courses', '?q=CS301')).d.rows[0].id;
  const asg = yes(await faculty.add('assignments', { title: 'T', course_id: cs301, due_on: D(5), max_marks: 10 }), 'assignment');
  no(await faculty.add('assignments', { title: 'T', course_id: other, due_on: D(5), max_marks: 10 }), 'assignment for another course', 403);
  const sub = yes(await st.add('submissions', { assignment_id: asg.id, answer: 'Mine', student_id: 1, marks: 10 }), 'submission'), sr = (await st.get('submissions', '/' + sub.id)).d;
  ok(sr.student_id === stId && sr.marks === null, 'student cannot submit for others or grade themselves', sr);
  no(await faculty.act('submission.grade', { id: sub.id, marks: 11 }), 'grade above maximum'); yes(await faculty.act('submission.grade', { id: sub.id, marks: 9 }), 'grade');
  no(await faculty.add('exams', { name: 'Extra', course_id: cs301, held_on: D(0), max_marks: 10, weight: 50 }), 'exam weights above 100%');
  const ex = (await admin.get('exams', '?size=100&f_published=0')).d.rows.find(x => x.course_id === cs301), ms = yes(await faculty.act('exam.sheet', { exam_id: ex.id }), 'mark list');
  no(await faculty.act('exam.publish', { id: ex.id }), 'publishing with missing marks');
  no(await faculty.act('exam.save', { exam_id: ex.id, rows: [{ id: ms.rows[0].id, marks: 999 }] }), 'marks above maximum');
  yes(await faculty.act('exam.save', { exam_id: ex.id, rows: ms.rows.map((r, i) => ({ id: r.id, marks: 80, absent: i === 1 })) }), 'save marks');
  ok((await st.get('marks')).d.total === 0, 'unpublished marks stay hidden');
  yes(await faculty.act('exam.publish', { id: ex.id }), 'publish');
  ok((await st.act('results')).d.semesters[0].courses[0].pct === 80, 'result is calculated', (await st.act('results')).d);
  no(await faculty.act('exam.save', { exam_id: ex.id, rows: [] }), 'editing published marks');
  const at = yes(await faculty.act('obe.attainment', { course_id: cs301 }), 'OBE attainment');
  ok(at.cos.length === 3 && at.pos.length === 5 && at.pos.every(p => p.value >= 0 && p.value <= 3), 'attainment values', at);

  // Fees and accounts
  const inv = (await st.get('invoices')).d.rows[0], look = async () => (await st.get('invoices', '/' + inv.id)).d;
  no(await accounts.act('fees.pay', { id: inv.id, amount: inv.balance + 1, mode: 'Cash' }), 'overpayment');
  no(await accounts.act('fees.pay', { id: inv.id, amount: -5, mode: 'Cash' }), 'negative payment');
  const pay = yes(await accounts.act('fees.pay', { id: inv.id, amount: 10000.5, mode: 'UPI', reference: 'X1' }), 'payment');
  let i2 = await look(); ok(i2.balance === inv.balance - 10000.5 && i2.status === 'Part paid', 'invoice balance', i2);
  ok((await st.req(pay.print)).d.includes('Fee receipt'), 'student prints receipt'); no(await student.req(pay.print), 'another student prints it', 403);
  yes(await accounts.act('fees.reverse', { id: pay.print.split('/').pop(), reason: 'Test' }), 'reverse receipt'); ok((await look()).balance === inv.balance, 'balance restored');
  yes(await accounts.act('fees.generate', { id: 1 }), 'generate invoices again'); ok((await st.get('invoices')).d.total === 1, 'no duplicate invoice');
  const aw = yes(await st.add('awards', { scheme_id: 1, reason: 'Need' }), 'scholarship application'); yes(await accounts.act('award.approve', { id: aw.id }), 'approve scholarship'); ok((await look()).discount === 15000, 'credit applied');
  const lg = Object.fromEntries((await accounts.get('ledgers')).d.rows.map(l => [l.name, l.id]));
  yes(await accounts.add('vouchers', { date: D(0), kind: 'Contra', debit_id: lg.Bank, credit_id: lg.Cash, amount: 100 }), 'manual voucher');
  no(await accounts.req('/api/e/vouchers/1', 'DELETE'), 'deleting a voucher', 403);
  const tb = yes(await accounts.act('trial'), 'trial balance'); ok(tb.debit === tb.credit && tb.debit > 0, 'books balance', [tb.debit, tb.credit]);
  const recv = tb.rows.find(r => r.name === 'Fees receivable').debit, bal = (await admin.get('invoices', '?size=200')).d.rows.reduce((a, r) => a + r.balance, 0);
  ok(Math.abs(recv - bal) < .01, 'ledger agrees with invoices', [recv, bal]);
  const tx = (await accounts.req(`/api/tally.xml?from=${D(-200)}&to=${D(0)}`)).d; ok((tx.match(/<VOUCHER /g) || []).length > 100 && tx.includes('</ENVELOPE>'), 'Tally export');
  const it = yes(await accounts.add('items', { sku: 'T1', name: 'Test item', unit: 'pc' }), 'stock item'), move = (kind, quantity) => accounts.add('stock_moves', { date: D(0), item_id: it.id, kind, quantity });
  yes(await move('Receipt', 5), 'stock in'); no(await move('Issue', 6), 'issuing more than stock'); yes(await move('Issue', 2), 'stock out'); ok((await accounts.get('items', '/' + it.id)).d.quantity === 3, 'stock level');

  // People
  const lv = yes(await faculty.add('leaves', { kind: 'Unpaid', from_date: D(40), to_date: D(41), employee_id: 1 }), 'leave request');
  ok((await hr.get('leaves', '/' + lv.id)).d.employee_id === faculty.me.user.employee_id, 'leave belongs to the requester');
  no(await faculty.act('leave.decide', { id: lv.id, decision: 'Approved' }), 'approving own leave', 403); yes(await hr.act('leave.decide', { id: lv.id, decision: 'Approved' }), 'approve leave');
  no(await faculty.add('leaves', { kind: 'Casual', from_date: D(41), to_date: D(42) }), 'overlapping leave');
  yes(await hr.act('payroll.run', { month: D(0).slice(0, 7) }), 'payroll'); no(await hr.act('payroll.run', { month: '2099-01' }), 'future payroll');
  const ps = (await faculty.get('payslips')).d.rows; ok(ps.length === 2 && ps.every(p => p.net === p.basic + p.allowances - p.deductions), 'own payslips', ps); ok((await faculty.req('/print/payslip/' + ps[0].id)).d.includes('Net pay'), 'print payslip');
  const em = yes(await hr.add('employees', { name: 'New Person', email: 'np@x.example', designation: 'Tutor' }), 'employee');
  no(await hr.act('employee.login', { id: em.id, role: 'admin' }), 'HR creates an administrator', 403); no(await admin.act('employee.login', { id: em.id, role: 'toString' }), 'reject inherited staff role names'); yes(await admin.act('employee.login', { id: em.id, role: 'faculty' }), 'staff login');
  const tk = yes(await admin.add('tasks', { title: 'T', assignee_id: faculty.me.user.employee_id }), 'task'); yes(await faculty.put('tasks', tk.id, { status: 'Done', title: 'Changed' }), 'finish task'); ok((await admin.get('tasks', '/' + tk.id)).d.title === 'T', 'assignee can change only the status');
  const cm = yes(await registrar.add('committees', { name: 'C' }), 'committee'); no(await registrar.add('committee_members', { committee_id: cm.id }), 'member without a person'); yes(await registrar.add('committee_meetings', { committee_id: cm.id, held_on: D(1), agenda: 'A' }), 'meeting');

  // Campus
  const bk = yes(await librarian.add('books', { accession_no: 'T-1', title: 'One copy', author: 'A', copies: 1 }), 'book'), ln = yes(await librarian.add('loans', { book_id: bk.id, student_id: stId }), 'issue book');
  no(await librarian.add('loans', { book_id: bk.id, student_id: 2 }), 'issuing the last copy twice'); yes(await librarian.act('library.renew', { id: ln.id }), 'renew'); yes(await librarian.act('library.return', { id: ln.id }), 'return');
  const late = (await librarian.get('loans', '?f_status=Issued&sort=due_on')).d.rows[0]; yes(await librarian.act('library.return', { id: late.id }), 'late return'); ok((await librarian.get('loans', '/' + late.id)).d.fine === 18, 'fine uses the new rate');
  no(await librarian.act('koha.search', { q: 'x' }), 'Koha search before it is connected');
  const rooms = (await warden.get('hostel_rooms', '?size=50')).d.rows, room = (h, n) => rooms.find(r => r.hostel_id__label.startsWith(h) && r.number === n).id, bed = room_id => warden.add('hostel_allocations', { student_id: stId, room_id, from_date: D(0) });
  no(await bed(room('Narmada', '203')), 'wrong hostel'); no(await bed(room('Kaveri', '204')), 'room under maintenance');
  let ha; for (const n of ['203', '202', '201']) { ha = await bed(room('Kaveri', n)); if (ha.s === 200) break; } yes(ha, 'allocate bed'); no(await bed(room('Kaveri', '203')), 'second bed'); yes(await warden.act('hostel.vacate', { id: ha.d.id }), 'vacate'); yes(await warden.act('hostel.occupancy'), 'occupancy');
  yes(await frontdesk.add('transport_allocations', { student_id: stId, route_id: 1, stop: 'Lake Road', from_date: D(0) }), 'bus seat');
  const gp = yes(await st.add('gate_passes', { reason: 'Home', leave_on: D(1), leave_time: '10:00', return_by: D(2) }), 'gate pass'); no(await warden.act('gate.out', { id: gp.id }), 'leaving without approval');
  yes(await warden.act('gate.decide', { id: gp.id, decision: 'Approved' }), 'approve pass'); yes(await frontdesk.act('gate.out', { id: gp.id }), 'out'); yes(await frontdesk.act('gate.in', { id: gp.id }), 'in');
  const vs = yes(await frontdesk.add('visitors', { name: 'V', phone: '+91 9000000002', purpose: 'P' }), 'visitor'); yes(await frontdesk.act('visitor.out', { id: vs.id }), 'visitor out'); yes(await frontdesk.add('desk_log', { date: D(0), kind: 'Courier', party: 'P', subject: 'S' }), 'post log');
  const ev = yes(await registrar.add('events', { title: 'E', starts_on: D(3), capacity: 1, status: 'Open for registration' }), 'event'); yes(await st.add('event_registrations', { event_id: ev.id }), 'register'); no(await student.add('event_registrations', { event_id: ev.id }), 'registering for a full event');

  // Student life
  const gr = yes(await st.add('grievances', { subject: 'S', details: 'D', status: 'Closed' }), 'grievance'); ok((await registrar.get('grievances', '/' + gr.id)).d.status === 'Open', 'student cannot set the status');
  yes(await registrar.put('grievances', gr.id, { status: 'Resolved', resolution: 'R' }), 'resolve'); no(await student.get('grievances', '/' + gr.id), 'student reads another grievance');
  const ce = yes(await st.add('certificates', { kind: 'Bonafide', purpose: 'Bank' }), 'certificate request'); no(await st.req('/print/certificate/' + ce.id), 'printing before issue'); yes(await registrar.act('certificate.issue', { id: ce.id }), 'issue');
  const code = (await st.get('certificates', '/' + ce.id)).d.verify_code; ok((await anon.req('/verify/' + code)).d.includes('genuine') && (await anon.req('/verify/000000000000')).d.includes('No certificate'), 'public verification');
  const fp = yes(await st.add('certificates', { kind: 'Fee paid' }), 'fee certificate request'); no(await registrar.act('certificate.issue', { id: fp.id }), 'fee certificate with dues');
  yes(await medical.add('medical_visits', { student_id: stId, visited_on: D(0), complaint: 'Cold' }), 'clinic visit'); ok((await st.get('medical_visits')).d.total === 1, 'student sees own visit');
  yes(await placement.add('companies', { name: 'Co' }), 'company'); no(await st.add('drive_applications', { drive_id: 3 }), 'closed drive'); yes(await st.add('drive_applications', { drive_id: 1 }), 'drive application');
  yes(await registrar.add('discipline_cases', { student_id: 2, occurred_on: D(0), incident: 'I' }), 'case'); yes(await placement.add('contributions', { alumnus_id: 1, received_on: D(0), amount: 500, mode: 'Cash' }), 'alumni contribution');
  const el = (await st.act('election.list')).d[0]; ok(el.candidates.every(c => c.votes === undefined), 'votes hidden while open'); ok(!JSON.stringify((await admin.get('candidates')).d).includes('"votes"'), 'votes hidden from the administrator too');
  yes(await st.act('election.vote', { election_id: el.id, candidate_id: el.candidates[0].id }), 'vote'); no(await st.act('election.vote', { election_id: el.id, candidate_id: el.candidates[1].id }), 'voting twice');
  no(await admin.act('election.vote', { election_id: el.id, candidate_id: 1 }), 'staff voting', 403); no(await registrar.add('candidates', { election_id: el.id, student_id: 9 }), 'adding a candidate after opening'); yes(await registrar.act('election.close', { id: el.id }), 'close'); ok((await st.act('election.list')).d[0].candidates[0].votes === 1, 'result');
  const sv = (await st.act('survey.open')).d[0], ans = Object.fromEntries(sv.questions.map(q => [q.id, q.kind === 'Yes / No' ? 'Yes' : q.kind === 'Text' ? 'Fine' : '4']));
  no(await st.act('survey.submit', { survey_id: sv.id, answers: {} }), 'empty survey'); yes(await st.act('survey.submit', { survey_id: sv.id, answers: ans }), 'survey'); no(await st.act('survey.submit', { survey_id: sv.id, answers: ans }), 'second response'); yes(await registrar.act('survey.results', { survey_id: sv.id }), 'survey results');

  // Completion: a diploma student clears dues and graduates
  let done = false; no(await registrar.act('completion.complete', { student_id: 1 }), 'graduating without clearance');
  for (const s of (await admin.get('students', '?q=DCA&size=50')).d.rows) {
    const c = (await registrar.act('completion.check', { student_id: s.id })).d; if (c.checks.some((k: any, i: number) => i !== 1 && !k.ok)) continue;
    for (const i of (await admin.get('invoices', `?f_student_id=${s.id}`)).d.rows) if (i.balance) yes(await accounts.act('fees.pay', { id: i.id, amount: i.balance, mode: 'Cash' }), 'clear dues');
    yes(await registrar.act('completion.complete', { student_id: s.id }), 'graduate'); done = (await registrar.get('alumni', '?q=' + encodeURIComponent(s.name))).d.total === 1; break;
  } ok(done, 'graduate joins alumni');

  // Files, messages, portals, analytics, audit
  const byte = new Uint8Array([65]), pf = yes(await faculty.req('/api/upload?name=notes.txt&visibility=Private', 'POST', byte), 'private file'); no(await admin.req('/files/' + pf.id), 'administrator opens a private file', 404);
  no(await student.add('student_documents', { title: 'x', file_id: pf.id }), 'attaching another person\'s file'); const ef = yes(await faculty.req('/api/upload?name=all.txt&visibility=Everyone', 'POST', byte), 'shared file'); ok((await student.req('/files/' + ef.id)).s === 200, 'student opens shared file');
  yes(await faculty.put('files', pf.id, { folder: 'F' }), 'owner edits file'); no(await student.req('/api/e/files/' + ef.id, 'DELETE'), 'student deletes a shared file', 403); yes(await faculty.req('/api/e/files/' + ef.id, 'DELETE'), 'owner deletes file');
  yes(await registrar.act('message.send', { title: 'Hi', body: 'B', audience: 'batch:1', channel: 'Email' }), 'notice'); ok((await st.act('inbox')).d.some(n => n.title === 'Hi'), 'notice arrives'); no(await registrar.act('outbox.flush'), 'sending email without a gateway');
  for (const [c, a, b] of [[admin, 'dashboard'], [frontdesk, 'dashboard'], [admin, 'analytics'], [admin, 'analytics', { program_id: 1 }], [admin, 'pipeline'], [admin, 'portal.applicant'], [st, 'timetable.grid'], [admin, 'timetable.grid', { batch_id: 1 }], [st, 'calendar.month', { month: D(0).slice(0, 7) }], [admin, 'portal.student', { student_id: 1 }]]) yes(await c.act(a, b), a);
  for (const k of ['idcard', 'marksheet']) ok((await admin.req(`/print/${k}/1`)).s === 200, 'print ' + k);
  const vt = (await admin.get('audit_log', '?q=vote')).d.rows; ok(vt.length && vt.every(r => r.username === 'anonymous' && !r.record_id), 'audit does not name voters', vt); yes(await admin.act('batch.promote', { id: 1 }), 'promote batch');
  await otpTests();
  await passkeyTests(`http://localhost:${PORT}`);
  await totpTests();
  const br = new Client(); let last; for (let i = 0; i < 8; i++) last = await br.req('/api/login', 'POST', { username: 'x@y.example', password: 'no' }); ok(last.s === 429, 'password guessing is slowed down', last.s); yes(await st.req('/api/logout', 'POST'), 'sign out');
}
newDb().then(DATABASE_URL => {
const srv: any = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], { env: { ...process.env, DATABASE_URL, PORT: String(PORT), HOST: '127.0.0.1', WEBAUTHN_RP_ID: 'localhost', WEBAUTHN_ORIGIN: `http://localhost:${PORT}` }, stdio: ['ignore', 'pipe', 'inherit'] });
srv.on('exit', async () => { await dropAll(); console.log(`${pass} passed, ${bad} failed`); process.exit(bad || !pass ? 1 : 0); });
srv.stdout.on('data', async d => { if (!/running/.test(d)) return; try { await main(); } catch (e) { bad++; console.log(e); } srv.kill(); });
}).catch(e => { console.error('The tests need PostgreSQL, see test/testdb.ts. ' + (e.message || e.code)); process.exit(1); });
