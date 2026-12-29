'use strict';
const crypto = require('node:crypto');
const { all, get, run, val, insert, tx } = require('./db');
const { MODULES, ENTITIES, ROLES } = require('./model');

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (msg, status = 400) => { throw new Fail(status, msg); };

/* ---------- Passwords & sessions ---------- */
const hash = pw => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(pw, s, 32).toString('hex'); };
const DUMMY = hash('not-a-real-password');
function check(pw, stored) {
  const [s, h] = (stored || DUMMY).split(':');
  const ok = crypto.timingSafeEqual(crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex'));
  return ok && !!stored;
}
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const TTL = 12 * 3600e3;
const tries = new Map();

function startSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), userId, Date.now() + TTL);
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
  const u = get(`SELECT u.*, c.must_change, s.batch_id FROM sessions x JOIN users u ON u.id=x.user_id JOIN credentials c ON c.user_id=u.id
    LEFT JOIN students s ON s.id=u.student_id WHERE x.token=? AND x.expires>? AND u.active=1`, sha(token), Date.now());
  if (!u) return null;
  u.perms = u.role === 'admin' ? Object.fromEntries(MODULES.map(m => [m.id, 2])) : Object.fromEntries(all('SELECT module,level FROM role_perms WHERE role=?', u.role).map(r => [r.module, r.level]));
  u.kind = u.role === 'applicant' ? 'applicant' : u.role === 'student' ? 'student' : 'employee';
  if (u.kind !== 'employee') u.perms = {}; // these roles only ever see their own rows
  return u;
}
const logout = token => token && run('DELETE FROM sessions WHERE token=?', sha(token));
const tempPassword = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from(crypto.randomBytes(10), b => a[b % a.length]).join('').replace(/^(.{5})/, '$1-'); };

function checkStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 10) fail('Use at least 10 characters for the password.');
  if (pw.length > 200) fail('That password is too long.');
}
/** Creates a login. Returns {username, password} with a one-time password unless one is given. */
function createUser({ username, name, role, employee_id, student_id, password }) {
  if (!ROLES[role]) fail('Unknown role.');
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
  const lv = level(u, e.module), extra = e.filter ? ' AND ' + bind(e.filter, u) : '';
  const rule = e.self[u.kind] || (u.kind !== 'applicant' ? e.self.any : null);
  if (lv > 0) {
    const w = lv > 1 && !e.locked;
    return { where: '1=1' + extra, full: w, create: w && !e.noCreate, edit: w && !e.noEdit, del: w && !e.noDelete, rule };
  }
  if (!rule) return { where: null };
  return { where: `(${bind(rule.where, u)})` + extra, selfOnly: true, create: !!rule.create, edit: !!rule.edit || !!e.ownerEdit, del: !!e.ownerEdit, rule };
}
function viewAllowed(u, m, v) {
  const lv = level(u, m.id), k = u.kind;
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
function audit(u, action, entity, id, detail) {
  insert('audit_log', { at: new Date().toLocaleString('sv-SE'), username: u ? u.username : 'public', action, entity, record_id: id, detail: String(detail || '').slice(0, 400) });
}
/** Faculty may only change records of courses they teach. */
function ownCourse(u, courseId) {
  if (u.role !== 'faculty') return;
  if (!val('SELECT 1 FROM courses WHERE id=? AND faculty_id=?', courseId, u.employee_id)) fail('You can only do this for courses assigned to you.', 403);
}

module.exports = { Fail, fail, login, logout, startSession, userFrom, createUser, setPassword, check, checkStrength, tempPassword, level, need, access, viewAllowed, audit, ownCourse, ENTITIES };
