import { all, run, update, setting, setSetting } from '../../core/db';
import { fail, need, createUser, setPassword, tempPassword } from '../../core/auth';
import { MODULES, ROLES } from '../model';
import { row, studentUser, employeeUser, SETTINGS, SECRET } from '../helpers';

export const actions: Record<string, (b: any, u: any) => any> = {
  'student.login'(b, u) {
    need(u, 'users');
    const s = row('students', b.id);
    if (studentUser(s.id)) fail('This student already has a login.');
    return { message: 'Login created.', credentials: createUser({ username: s.roll_no, name: s.name, role: 'student', student_id: s.id }) };
  },
  'employee.login'(b, u) {
    need(u, 'users');
    if (u.role !== 'admin') fail('Only an administrator can create staff logins.', 403);
    if (['student', 'applicant'].includes(b.role)) fail('Choose a staff role.');
    const e = row('employees', b.id);
    if (employeeUser(e.id)) fail('This employee already has a login.');
    return { message: 'Login created.', credentials: createUser({ username: e.email, name: e.name, role: b.role, employee_id: e.id }) };
  },
  'user.reset'(b, u) {
    need(u, 'users');
    if (u.role !== 'admin') fail('Only an administrator can reset passwords.', 403);
    const t = row('users', b.id);
    const pw = tempPassword();
    setPassword(t.id, pw, true);
    return { message: 'Password reset.', credentials: { username: t.username, password: pw } };
  },
  'batch.promote'(b, u) {
    need(u, 'programs');
    const t = row('batches', b.id), p = row('programs', t.program_id);
    if (t.semester >= p.semesters) fail('This batch is already in its final semester.');
    update('batches', t.id, { semester: t.semester + 1 });
    return { message: `${t.name} is now in semester ${t.semester + 1}. Update its timetable.` };
  },
  'roles.get'(b, u) {
    need(u, 'users', 1);
    return { roles: ROLES, modules: MODULES.map(m => ({ id: m.id, name: m.name, group: m.group })), perms: all('SELECT * FROM role_perms') };
  },
  'roles.set'(b, u) {
    if (u.role !== 'admin') fail('Only an administrator can change permissions.', 403);
    if (!Object.hasOwn(ROLES, b.role) || ['admin', 'student', 'applicant'].includes(b.role)) fail('This role has fixed permissions.');
    if (!MODULES.some(m => m.id === b.module) || ![0, 1, 2].includes(b.level)) fail('Unknown permission.');
    run('INSERT INTO role_perms VALUES(?,?,?) ON CONFLICT(role,module) DO UPDATE SET level=excluded.level', b.role, b.module, b.level);
    return { message: 'Permission saved.' };
  },
  'settings.get'(b, u) {
    need(u, 'setup');
    return Object.fromEntries(SETTINGS.map(k => [k, SECRET.has(k) ? (setting(k) ? '••••••••' : '') : setting(k)]));
  },
  'settings.set'(b, u) {
    need(u, 'setup');
    if (u.role !== 'admin') fail('Only an administrator can change settings.', 403);
    for (const k of ['koha_url', 'gateway_url']) if (b[k] && !/^https?:\/\/[^\s]+$/.test(b[k])) fail('Addresses must start with http:// or https://');
    for (const k of ['attendance_min', 'loan_days', 'loan_limit', 'fine_per_day', 'co_target']) if (k in b && !(Number(b[k]) >= 0)) fail('Limits must be numbers of zero or more.');
    for (const k of SETTINGS) if (k in b && !(SECRET.has(k) && /^•+$/.test(b[k]))) setSetting(k, String(b[k]).slice(0, 500));
    return { message: 'Settings saved.' };
  },
};
