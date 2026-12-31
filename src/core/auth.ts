import crypto from 'node:crypto';
import { all, get, run, val, insert, tx } from './db';
import { Fail, fail } from './errors';
import { MODULES, ENTITIES, ROLES } from '../domain/model';

/* ---------- Passwords & sessions ---------- */
const hash = pw => {
  const s = crypto.randomBytes(16);
  return s.toString('hex') + ':' + crypto.scryptSync(pw, s, 32).toString('hex');
};
const DUMMY = hash('not-a-real-password');

function check(pw, stored) {
  const [s, h] = (stored || DUMMY).split(':');
  const ok = crypto.timingSafeEqual(crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex'));
  return ok && !!stored;
}

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const TTL = 12 * 3600e3;
const tries = new Map();

/** via: 'code' for OTP, MPIN and fingerprint sign-ins, which do not depend on the one-time password. */
function startSession(userId, via = 'password') {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions(token,user_id,expires,via) VALUES(?,?,?,?)', sha(token), userId, Date.now() + TTL, via);
  run("UPDATE users SET last_login=datetime('now','localtime') WHERE id=?", userId);
  return token;
}

function login(username, password, ip) {
  const key = ip + '|' + String(username).toLowerCase();
  const t = tries.get(key) || { n: 0, at: 0 };
  if (t.n >= 6 && Date.now() - t.at < 10 * 60e3) fail('Too many attempts. Try again in 10 minutes.', 429);
  const u = get('SELECT u.id,u.active,c.hash FROM users u JOIN credentials c ON c.user_id=u.id WHERE u.username=? COLLATE NOCASE', String(username || ''));
  if (!check(password || '', u && u.hash) || !u.active) {
    if (tries.size > 10000) tries.clear();
    tries.set(key, { n: Date.now() - t.at > 10 * 60e3 ? 1 : t.n + 1, at: Date.now() });
    fail('That username and password do not match.', 401);
  }
  tries.delete(key);
  return startSession(u.id);
}

function userFrom(token) {
  if (!token) return null;
  const u = get(`SELECT u.*, c.must_change AND coalesce(x.via,'password')='password' must_change, s.batch_id FROM sessions x JOIN users u ON u.id=x.user_id JOIN credentials c ON c.user_id=u.id
    LEFT JOIN students s ON s.id=u.student_id WHERE x.token=? AND x.expires>? AND u.active=1`, sha(token), Date.now());
  if (!u) return null;
  u.perms = u.role === 'admin'
    ? Object.fromEntries(MODULES.map(m => [m.id, 2]))
    : Object.fromEntries(all('SELECT module,level FROM role_perms WHERE role=?', u.role).map(r => [r.module, r.level]));
  u.kind = u.role === 'applicant' ? 'applicant' : u.role === 'student' ? 'student' : 'employee';
  if (u.kind !== 'employee') u.perms = {}; // these roles only ever see their own rows
  return u;
}

const logout = token => token && run('DELETE FROM sessions WHERE token=?', sha(token));

const tempPassword = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(10), b => a[b % a.length]).join('').replace(/^(.{5})/, '$1-');
};

function checkStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 10) fail('Use at least 10 characters for the password.');
  if (pw.length > 200) fail('That password is too long.');
}

/** Creates a login. Returns {username, password} with a one-time password unless one is given. */
function createUser({ username, name, role, employee_id, student_id, password }: any): any {
  if (!Object.hasOwn(ROLES, role)) fail('Unknown role.');
  if (val('SELECT 1 FROM users WHERE username=? COLLATE NOCASE', username)) fail('A login with this username already exists.');
  const temp = password || tempPassword();
  return tx(() => {
    const id = insert('users', { username, name, role, employee_id, student_id, active: 1 });
    run('INSERT INTO credentials VALUES(?,?,?)', id, hash(temp), password ? 0 : 1);
    return { id, username, password: temp };
  });
}

function setPassword(userId, pw, mustChange) {
  run('UPDATE credentials SET hash=?, must_change=? WHERE user_id=?', hash(pw), mustChange ? 1 : 0, userId);
  run('DELETE FROM sessions WHERE user_id=?', userId);
}

/* ---------- Authorisation ---------- */
const level = (u, m) => (u && u.perms[m]) || 0;
const need = (u, m, l = 2) => { if (level(u, m) < l) fail('You do not have permission to do this.', 403); };
const bind = (sql, u) => sql.replace(/:(sid|eid|uid|bid|staff)\b/g, (_, k) => String(k === 'staff' ? +(u.kind === 'employee') : Number({ sid: u.student_id, eid: u.employee_id, uid: u.id, bid: u.batch_id }[k]) || -1));

/** What may this user do with this entity? where=null means no read access. */
function access(u, e) {
  const lv = level(u, e.module);
  const extra = e.filter ? ' AND ' + bind(e.filter, u) : '';
  const rule = e.self[u.kind] || (u.kind !== 'applicant' ? e.self.any : null);
  if (lv > 0) {
    const w = lv > 1 && !e.locked;
    return { where: '1=1' + extra, full: w, create: w && !e.noCreate, edit: w && !e.noEdit, del: w && !e.noDelete, rule };
  }
  if (!rule) return { where: null };
  return { where: `(${bind(rule.where, u)})` + extra, selfOnly: true, create: !!rule.create, edit: !!rule.edit || !!e.ownerEdit, del: !!e.ownerEdit, rule };
}

function viewAllowed(u, m, v) {
  const lv = level(u, m.id);
  const k = u.kind;
  if (k === 'applicant') return v.id === 'applicant' || v.id === 'inbox';
  if (v.level) return lv >= v.level;
  switch (v.id) {
    case 'student': return k === 'student' || level(u, 'students') > 0;
    case 'faculty': return k === 'employee' && !!(u.employee_id || lv);
    case 'applicant': return level(u, 'admission') > 0;
    case 'marksheet': case 'ballot': return k === 'student' || lv > 0;
    case 'grid': return true;
    case 'board': return k === 'employee';
    default: return true;
  }
}

function audit(u: any, action: string, entity: string, id: any, detail?: any) {
  insert('audit_log', { at: new Date().toLocaleString('sv-SE'), username: u ? u.username : 'public', action, entity, record_id: id, detail: String(detail || '').slice(0, 400) });
}

/** Faculty may only change records of courses they teach. */
function ownCourse(u, courseId) {
  if (u.role !== 'faculty') return;
  if (!val('SELECT 1 FROM courses WHERE id=? AND faculty_id=?', courseId, u.employee_id)) fail('You can only do this for courses assigned to you.', 403);
}

/* ---------- OTP sign-in, then MPIN ---------- */
const OTP_TTL = 10 * 60e3, STEP_TTL = 10 * 60e3;
const otpSends = new Map(), otpIps = new Map();
const isMail = c => c.includes('@');
// Phone numbers match on their last 10 digits, so "+91 98765 43210" and "9876543210" are the same
const keyOf = c => { const s = String(c || '').trim(); return isMail(s) ? s.toLowerCase() : s.replace(/\D/g, '').slice(-10); };
const otpHash = (key, code) => sha(key + ':' + code);

function findByContact(key) {
  // An administrator created by the setup script has no staff record, so an email username counts as their address
  const email = "coalesce(s.email,e.email,a.email,CASE WHEN u.username LIKE '%@%' THEN u.username END)";
  return get(`SELECT u.id, ${email} email, coalesce(s.phone,e.phone,a.phone) phone
    FROM users u LEFT JOIN students s ON s.id=u.student_id LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN applications a ON a.user_id=u.id
    WHERE u.active=1 AND ${isMail(key) ? `lower(${email})=?` : "substr(replace(replace(replace(replace(coalesce(s.phone,e.phone,a.phone),' ',''),'-',''),'+',''),'(',''),-10)=?"} ORDER BY u.id LIMIT 1`, key) || null;
}

// Always answers the same way, so it cannot be used to find out which contacts have accounts
function sendOtp(contact, ip): { code?: string; channel?: string; recipient?: string } {
  const key = keyOf(contact);
  if (!key || (isMail(key) ? !/^\S+@\S+\.\S+$/.test(key) : key.length !== 10)) fail('Enter a valid email ID or 10-digit mobile number.');
  // Each message can cost money, so one connection cannot request them without end. A campus shares one address, hence the high limit.
  const w = otpIps.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - w.at > 15 * 60e3) { w.n = 0; w.at = Date.now(); }
  if (w.n >= 100) fail('Too many codes requested from this connection. Try again in 15 minutes.', 429);
  w.n++; if (otpIps.size > 10000) otpIps.clear(); otpIps.set(ip, w);
  const t = otpSends.get(key) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 15 * 60e3) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 5) fail('Too many codes requested. Try again in 15 minutes.', 429);
  t.n++; if (otpSends.size > 10000) otpSends.clear(); otpSends.set(key, t);
  const u = findByContact(key);
  if (!u) fail(`We couldn't find an account associated with ${String(contact).trim()}.`, 404); // only people already in this institute's records can sign in
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  run('INSERT INTO otps VALUES(?,?,?,?,0) ON CONFLICT(contact) DO UPDATE SET user_id=excluded.user_id, hash=excluded.hash, expires=excluded.expires, fails=0',
    key, u.id, otpHash(key, code), Date.now() + OTP_TTL);
  // The route sends the code, and shows it on screen only in a local demo
  return { code, channel: isMail(key) ? 'Email' : 'SMS', recipient: isMail(key) ? u.email : u.phone };
}

function verifyOtp(contact, code, reset) {
  const key = keyOf(contact);
  const r = get('SELECT * FROM otps WHERE contact=?', key);
  if (!r || r.expires < Date.now()) fail('That code has expired. Ask for a new one.', 400);
  if (r.fails >= 5) fail('Too many wrong codes. Ask for a new one.', 429);
  const a = Buffer.from(otpHash(key, String(code || '').trim())), b = Buffer.from(r.hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    run('UPDATE otps SET fails=fails+1 WHERE contact=?', key);
    fail('That code is not correct.', 400);
  }
  run('DELETE FROM otps WHERE contact=?', key);
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM auth_steps WHERE expires<?', Date.now());
  run('INSERT INTO auth_steps VALUES(?,?,?,?)', sha(token), r.user_id, reset ? 'reset' : 'verify', Date.now() + STEP_TTL);
  // "reset" means the user forgot their MPIN, so they set a new one instead of entering it
  const hasMpin = !reset && !!val('SELECT 1 FROM mpins WHERE user_id=?', r.user_id);
  const fingerprint = !reset && !!val('SELECT 1 FROM webauthn_credentials WHERE user_id=?', r.user_id);
  return { token, mpin: hasMpin, fingerprint };
}

function step(token) {
  const s = get('SELECT * FROM auth_steps WHERE token=?', sha(String(token || '')));
  if (!s || s.expires < Date.now()) fail('Your sign-in has expired. Start again.', 401);
  return s;
}

function setMpin(token, mpin) {
  const s = step(token);
  if (!/^\d{4}$/.test(String(mpin || ''))) fail('Your MPIN must be 4 digits.');
  if (s.purpose === 'verify' && val('SELECT 1 FROM mpins WHERE user_id=?', s.user_id)) fail('Use your MPIN to sign in.', 403);
  run('INSERT INTO mpins VALUES(?,?,0) ON CONFLICT(user_id) DO UPDATE SET hash=excluded.hash, fails=0', s.user_id, hash(String(mpin)));
  run('DELETE FROM auth_steps WHERE token=?', sha(token));
  return startSession(s.user_id, 'code');
}

function loginMpin(token, mpin) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Create a new MPIN first.', 403);
  const m = get('SELECT hash, fails FROM mpins WHERE user_id=?', s.user_id) || fail('Set your MPIN first.', 400);
  if (m.fails >= 5) { run('DELETE FROM auth_steps WHERE token=?', sha(token)); fail('Too many wrong MPINs. Sign in with your OTP again.', 403); }
  if (!check(String(mpin || ''), m.hash)) {
    run('UPDATE mpins SET fails=fails+1 WHERE user_id=?', s.user_id);
    fail('That MPIN is not correct.', 401);
  }
  run('UPDATE mpins SET fails=0 WHERE user_id=?', s.user_id);
  run('DELETE FROM auth_steps WHERE token=?', sha(token));
  return startSession(s.user_id, 'code');
}

export {
  Fail,
  fail,
  sendOtp,
  verifyOtp,
  step,
  setMpin,
  loginMpin,
  login,
  logout,
  startSession,
  userFrom,
  createUser,
  setPassword,
  check,
  checkStrength,
  tempPassword,
  level,
  need,
  access,
  viewAllowed,
  audit,
  ownCourse,
  ENTITIES,
};
