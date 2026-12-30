import { Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';
import type { EntityDef, ModuleDef, ModuleViewDef } from '@vidyenzo/shared';
import { ENTITIES, MODULES, ROLES } from '@vidyenzo/shared';
import { DatabaseService } from '../../database/database.service';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';

export interface AccessResult {
  where: string | null;
  full?: boolean;
  selfOnly?: boolean;
  create?: boolean;
  edit?: boolean;
  del?: boolean;
  rule?: any;
}

@Injectable()
export class AuthService {
  private readonly DUMMY: string;
  private readonly TTL = 12 * 3600e3;
  private readonly tries = new Map<string, { n: number; at: number }>();

  constructor(private readonly db: DatabaseService) {
    this.DUMMY = this.hash('not-a-real-password');
  }

  hash(pw: string): string {
    const s = crypto.randomBytes(16);
    return s.toString('hex') + ':' + crypto.scryptSync(pw, s, 32).toString('hex');
  }

  check(pw: string, stored?: string | null): boolean {
    const [s, h] = (stored || this.DUMMY).split(':');
    const ok = crypto.timingSafeEqual(crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex'));
    return ok && !!stored;
  }

  private sha(t: string): string {
    return crypto.createHash('sha256').update(t).digest('hex');
  }

  startSession(userId: number): string {
    const token = crypto.randomBytes(32).toString('base64url');
    this.db.run('DELETE FROM sessions WHERE expires<?', Date.now());
    this.db.run('INSERT INTO sessions VALUES(?,?,?)', this.sha(token), userId, Date.now() + this.TTL);
    this.db.run("UPDATE users SET last_login=datetime('now','localtime') WHERE id=?", userId);
    return token;
  }

  login(username: string, password: string, ip: string): string {
    const key = ip + '|' + String(username).toLowerCase();
    const t = this.tries.get(key) || { n: 0, at: 0 };
    if (t.n >= 6 && Date.now() - t.at < 10 * 60e3) {
      fail('Too many attempts. Try again in 10 minutes.', 429);
    }
    const u = this.db.get<{ id: number; active: number; hash: string }>(
      'SELECT u.id,u.active,c.hash FROM users u JOIN credentials c ON c.user_id=u.id WHERE u.username=? COLLATE NOCASE',
      String(username || ''),
    );
    if (!this.check(password || '', u && u.hash) || !u?.active) {
      if (this.tries.size > 10000) this.tries.clear();
      this.tries.set(key, { n: Date.now() - t.at > 10 * 60e3 ? 1 : t.n + 1, at: Date.now() });
      fail('That username and password do not match.', 401);
    }
    this.tries.delete(key);
    return this.startSession(u.id);
  }

  userFrom(token?: string): SessionUser | null {
    if (!token) return null;
    const u = this.db.get<SessionUser>(
      `SELECT u.*, c.must_change, s.batch_id FROM sessions x
       JOIN users u ON u.id=x.user_id
       JOIN credentials c ON c.user_id=u.id
       LEFT JOIN students s ON s.id=u.student_id
       WHERE x.token=? AND x.expires>? AND u.active=1`,
      this.sha(token),
      Date.now(),
    );
    if (!u) return null;
    u.perms =
      u.role === 'admin'
        ? Object.fromEntries(MODULES.map(m => [m.id, 2]))
        : Object.fromEntries(
            this.db.all<{ module: string; level: number }>('SELECT module,level FROM role_perms WHERE role=?', u.role).map(r => [r.module, r.level]),
          );
    u.kind = u.role === 'applicant' ? 'applicant' : u.role === 'student' ? 'student' : 'employee';
    if (u.kind !== 'employee') u.perms = {};
    return u;
  }

  logout(token?: string): void {
    if (token) this.db.run('DELETE FROM sessions WHERE token=?', this.sha(token));
  }

  tempPassword(): string {
    const a = 'abcdefghjkmnpqrstuvwxyz23456789';
    return Array.from(crypto.randomBytes(10), b => a[b % a.length])
      .join('')
      .replace(/^(.{5})/, '$1-');
  }

  checkStrength(pw: unknown): void {
    if (typeof pw !== 'string' || pw.length < 10) fail('Use at least 10 characters for the password.');
    if (pw.length > 200) fail('That password is too long.');
  }

  createUser(opts: {
    username: string;
    name: string;
    role: string;
    employee_id?: number;
    student_id?: number;
    password?: string;
  }): { id: number; username: string; password: string } {
    if (!Object.hasOwn(ROLES, opts.role)) fail('Unknown role.');
    if (this.db.val('SELECT 1 FROM users WHERE username=? COLLATE NOCASE', opts.username)) {
      fail('A login with this username already exists.');
    }
    const temp = opts.password || this.tempPassword();
    return this.db.tx(() => {
      const id = this.db.insert('users', {
        username: opts.username,
        name: opts.name,
        role: opts.role,
        employee_id: opts.employee_id,
        student_id: opts.student_id,
        active: 1,
      });
      this.db.run('INSERT INTO credentials VALUES(?,?,?)', id, this.hash(temp), opts.password ? 0 : 1);
      return { id, username: opts.username, password: temp };
    });
  }

  setPassword(userId: number, pw: string, mustChange: boolean): void {
    this.db.run('UPDATE credentials SET hash=?, must_change=? WHERE user_id=?', this.hash(pw), mustChange ? 1 : 0, userId);
    this.db.run('DELETE FROM sessions WHERE user_id=?', userId);
  }

  /* ---------- Authorisation ---------- */
  level(u: SessionUser | undefined, m: string): number {
    return (u && u.perms[m]) || 0;
  }

  need(u: SessionUser, m: string, l = 2): void {
    if (this.level(u, m) < l) fail('You do not have permission to do this.', 403);
  }

  private bind(sql: string, u: SessionUser): string {
    return sql.replace(/:(sid|eid|uid|bid|staff)\b/g, (_, k) =>
      String(k === 'staff' ? +(u.kind === 'employee') : Number({ sid: u.student_id, eid: u.employee_id, uid: u.id, bid: u.batch_id }[k]) || -1),
    );
  }

  access(u: SessionUser, e: EntityDef): AccessResult {
    const lv = this.level(u, e.module);
    const extra = e.filter ? ' AND ' + this.bind(e.filter, u) : '';
    const rule = e.self[u.kind] || (u.kind !== 'applicant' ? e.self.any : undefined);
    if (lv > 0) {
      const w = lv > 1 && !e.locked;
      return { where: '1=1' + extra, full: w, create: w && !e.noCreate, edit: w && !e.noEdit, del: w && !e.noDelete, rule };
    }
    if (!rule) return { where: null };
    return {
      where: `(${this.bind(rule.where, u)})` + extra,
      selfOnly: true,
      create: !!rule.create,
      edit: !!rule.edit || !!e.ownerEdit,
      del: !!e.ownerEdit,
      rule,
    };
  }

  viewAllowed(u: SessionUser, m: ModuleDef, v: ModuleViewDef): boolean {
    const lv = this.level(u, m.id);
    const k = u.kind;
    if (k === 'applicant') return v.id === 'applicant' || v.id === 'inbox';
    if (v.level) return lv >= v.level;
    switch (v.id) {
      case 'student':
        return k === 'student' || this.level(u, 'students') > 0;
      case 'faculty':
        return k === 'employee' && !!(u.employee_id || lv);
      case 'applicant':
        return this.level(u, 'admission') > 0;
      case 'marksheet':
      case 'ballot':
        return k === 'student' || lv > 0;
      case 'grid':
        return true;
      case 'board':
        return k === 'employee';
      default:
        return true;
    }
  }

  audit(u: { username: string } | null | undefined, action: string, entity: string | null, id: number | null, detail?: string): void {
    this.db.insert('audit_log', {
      at: new Date().toLocaleString('sv-SE'),
      username: u ? u.username : 'public',
      action,
      entity,
      record_id: id,
      detail: String(detail || '').slice(0, 400),
    });
  }

  ownCourse(u: SessionUser, courseId: number): void {
    if (u.role !== 'faculty') return;
    if (!this.db.val('SELECT 1 FROM courses WHERE id=? AND faculty_id=?', courseId, u.employee_id)) {
      fail('You can only do this for courses assigned to you.', 403);
    }
  }

  buildBoot(u: SessionUser) {
    const ents: Record<string, any> = {};
    for (const e of Object.values(ENTITIES)) {
      const a = this.access(u, e);
      if (a.where === null) continue;
      ents[e.key] = {
        key: e.key,
        module: e.module,
        label: e.label,
        fields: e.fields.filter(f => !f.hidden),
        selfOnly: !!a.selfOnly,
        create: !!a.create,
        edit: !!a.edit,
        del: !!a.del,
        ownerEdit: !!e.ownerEdit && !a.full,
        import: !!(a.full && a.create),
        createFields: a.full ? null : a.rule && a.rule.create,
        editFields: a.full || e.ownerEdit ? null : a.rule && a.rule.edit,
        editWhen: a.full ? null : a.rule && a.rule.editWhen,
        actions: e.actions.filter(x =>
          x.name ? this.level(u, x.module || e.module) >= (x.level || 2) : (x.self && a.where) || this.level(u, x.module || e.module) >= 1,
        ),
      };
    }
    const mods = MODULES.map(m => ({
      ...m,
      level: this.level(u, m.id),
      views: m.views.filter(v => this.viewAllowed(u, m, v)),
      entities: Object.values(ents)
        .filter((e: any) => e.module === m.id)
        .map((e: any) => e.key),
    })).filter(m => m.views.length || m.entities.length);

    return {
      user: {
        id: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        roleName: ROLES[u.role],
        kind: u.kind,
        student_id: u.student_id,
        employee_id: u.employee_id,
        mustChange: !!u.must_change,
      },
      groups: require('@vidyenzo/shared').GROUPS,
      modules: mods,
      entities: ents,
      roles: ROLES,
      institute: this.db.setting('institute_name'),
      demo: this.db.setting('demo') === '1',
      unread: this.db.val<number>('SELECT count(*) FROM notifications WHERE user_id=? AND seen=0', u.id),
    };
  }
}
