'use strict';
const { all, val, tx, insert, setting, next, today } = require('../core/db');
const { ENTITIES } = require('../domain/model');
const A = require('../core/auth');
const { fail } = require('../core/errors');
const { coerce } = require('../core/repository');
const { notify } = require('../domain/helpers');

const applyHits = new Map();

function apply(b, ip) {
  if (setting('admissions_open') !== '1') fail('Admissions are closed at the moment.');
  const h = applyHits.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - h.at > 3600e3) { h.n = 0; h.at = Date.now(); }
  if (h.n >= 10) fail('Too many applications from this connection. Try again later.', 429);
  A.checkStrength(b.password);
  const e = ENTITIES.applications;
  const r = {};
  for (const n of ['name', 'email', 'phone', 'dob', 'gender', 'category', 'program_id', 'last_score', 'guardian_name', 'address']) {
    const f = e.fields.find(x => x.name === n);
    r[n] = coerce(f, b[n]);
    if ((f.req || n === 'dob') && r[n] === null) fail(`${f.label} is required.`);
  }
  if (r.last_score > 100) fail('The previous score is a percentage, so it cannot be above 100.');
  if (val("SELECT status FROM programs WHERE id=?", r.program_id) !== 'Active') fail('This program is not taking applications.');
  if (applyHits.size > 10000) applyHits.clear();
  return tx(() => {
    const no = next(`APP-${today().slice(0, 4)}-`);
    const id = A.createUser({ username: r.email, name: r.name, role: 'applicant', password: b.password }).id;
    insert('applications', { ...r, app_no: no, status: 'Submitted', user_id: id });
    A.audit(null, 'apply', 'applications', null, no);
    notify(all("SELECT id FROM users WHERE role='registrar' AND active=1").map(x => x.id), 'New application', `${no}: ${r.name}`, '#/m/admission/applications');
    h.n++;
    applyHits.set(ip, h);
    return { app_no: no, token: A.startSession(id) };
  });
}

module.exports = { apply };
