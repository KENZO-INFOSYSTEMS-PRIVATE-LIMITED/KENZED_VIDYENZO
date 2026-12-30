import { MODULES, ROLES } from '@vidyenzo/shared';
import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import { SECRET, SETTINGS, type DomainHelpers } from '../helpers';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createAdminActions(db: DatabaseService, auth: AuthService, h: DomainHelpers) {
  return {
    'student.login'(b: any, u: SessionUser) {
      auth.need(u, 'users');
      const s = h.row('students', b.id);
      if (h.studentUser(s.id)) fail('This student already has a login.');
      return { message: 'Login created.', credentials: auth.createUser({ username: s.roll_no, name: s.name, role: 'student', student_id: s.id }) };
    },
    'employee.login'(b: any, u: SessionUser) {
      auth.need(u, 'users');
      if (u.role !== 'admin') fail('Only an administrator can create staff logins.', 403);
      if (['student', 'applicant'].includes(b.role)) fail('Choose a staff role.');
      const e = h.row('employees', b.id);
      if (h.employeeUser(e.id)) fail('This employee already has a login.');
      return { message: 'Login created.', credentials: auth.createUser({ username: e.email, name: e.name, role: b.role, employee_id: e.id }) };
    },
    'user.reset'(b: any, u: SessionUser) {
      auth.need(u, 'users');
      if (u.role !== 'admin') fail('Only an administrator can reset passwords.', 403);
      const t = h.row('users', b.id);
      const pw = auth.tempPassword();
      auth.setPassword(t.id, pw, true);
      return { message: 'Password reset.', credentials: { username: t.username, password: pw } };
    },
    'batch.promote'(b: any, u: SessionUser) {
      auth.need(u, 'programs');
      const t = h.row('batches', b.id);
      const p = h.row('programs', t.program_id);
      if (t.semester >= p.semesters) fail('This batch is already in its final semester.');
      db.update('batches', t.id, { semester: t.semester + 1 });
      return { message: `${t.name} is now in semester ${t.semester + 1}. Update its timetable.` };
    },
    'roles.get'(_b: any, u: SessionUser) {
      auth.need(u, 'users', 1);
      return {
        roles: ROLES,
        modules: MODULES.map(m => ({ id: m.id, name: m.name, group: m.group })),
        perms: db.all('SELECT * FROM role_perms'),
      };
    },
    'roles.set'(b: any, u: SessionUser) {
      if (u.role !== 'admin') fail('Only an administrator can change permissions.', 403);
      if (!Object.hasOwn(ROLES, b.role) || ['admin', 'student', 'applicant'].includes(b.role)) fail('This role has fixed permissions.');
      if (!MODULES.some(m => m.id === b.module) || ![0, 1, 2].includes(b.level)) fail('Unknown permission.');
      db.run('INSERT INTO role_perms VALUES(?,?,?) ON CONFLICT(role,module) DO UPDATE SET level=excluded.level', b.role, b.module, b.level);
      return { message: 'Permission saved.' };
    },
    'settings.get'(_b: any, u: SessionUser) {
      auth.need(u, 'setup');
      return Object.fromEntries(SETTINGS.map(k => [k, SECRET.has(k) ? (db.setting(k) ? '••••••••' : '') : db.setting(k)]));
    },
    'settings.set'(b: any, u: SessionUser) {
      auth.need(u, 'setup');
      if (u.role !== 'admin') fail('Only an administrator can change settings.', 403);
      for (const k of ['koha_url', 'gateway_url']) if (b[k] && !/^https?:\/\/[^\s]+$/.test(b[k])) fail('Addresses must start with http:// or https://');
      for (const k of ['attendance_min', 'loan_days', 'loan_limit', 'fine_per_day', 'co_target']) {
        if (k in b && !(Number(b[k]) >= 0)) fail('Limits must be numbers of zero or more.');
      }
      for (const k of SETTINGS) {
        if (k in b && !(SECRET.has(k) && /^•+$/.test(b[k]))) db.setSetting(k, String(b[k]).slice(0, 500));
      }
      return { message: 'Settings saved.' };
    },
  };
}
