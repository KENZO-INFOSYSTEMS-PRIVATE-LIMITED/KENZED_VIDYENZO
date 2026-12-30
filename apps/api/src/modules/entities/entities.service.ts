import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EntityDef, FieldDef } from '@vidyenzo/shared';
import { ENTITIES, ROLES } from '@vidyenzo/shared';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { HooksService } from '../actions/hooks';
import { fail, friendly } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';

@Injectable()
export class EntitiesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly hooks: HooksService,
  ) {}

  visible(e: EntityDef): FieldDef[] {
    return e.fields.filter(f => !f.hidden);
  }

  private labelSql(ref: string, idExpr: string): string {
    return `(SELECT ${ENTITIES[ref].title} FROM ${ref} WHERE ${ref}.id=${idExpr})`;
  }

  private selectSql(e: EntityDef, where: string): string {
    const vis = this.visible(e);
    const cols = [
      't.id',
      ...vis.map(f => 't.' + f.name),
      ...vis.filter(f => f.ref).map(f => `${this.labelSql(f.ref!, 't.' + f.name)} AS ${f.name}__label`),
      ...vis.filter(f => f.type === 'file').map(f => `(SELECT name FROM files WHERE files.id=t.${f.name}) AS ${f.name}__label`),
      `(${e.title.replace(/\b(id)\b/g, 't.id')}) AS _label`,
      't.created_at',
    ];
    return `SELECT ${cols.join(',')} FROM ${e.key} t WHERE ${where}`;
  }

  list(u: SessionUser, e: EntityDef, q: URLSearchParams, forExport = false) {
    const a = this.auth.access(u, e);
    if (a.where === null) fail('You do not have access to this.', 403);
    const conds: string[] = [];
    const p: any[] = [];
    const fields = this.visible(e);
    const text = String(q.get('q') || '').trim().slice(0, 100);
    if (text) {
      const cs = fields.filter(f => !['bool', 'file', 'money', 'num'].includes(f.type)).map(f => (f.ref ? f.name + '__label' : f.name));
      conds.push('(' + cs.map(c => `${c} LIKE ? ESCAPE '\\'`).join(' OR ') + ')');
      cs.forEach(() => p.push('%' + text.replace(/[\\%_]/g, '\\$&') + '%'));
    }
    for (const f of fields) {
      if (q.has('f_' + f.name)) {
        conds.push(f.name + '=?');
        p.push(q.get('f_' + f.name));
      }
    }
    const w = conds.length ? ' WHERE ' + conds.join(' AND ') : '';
    const base = `FROM (${this.selectSql(e, a.where)})${w}`;
    const sf = fields.find(f => f.name === q.get('sort'));
    const sort = sf ? (sf.ref ? sf.name + '__label' : sf.name) : e.sort || 'id';
    const desc = sf ? q.get('dir') === 'desc' : e.sort ? !!e.desc : true;
    const size = forExport ? 50000 : Math.min(200, Math.max(1, Number(q.get('size')) || 25));
    const page = Math.max(1, Number(q.get('page')) || 1);
    return {
      rows: this.db.all(`SELECT * ${base} ORDER BY ${sort} ${desc ? 'DESC' : 'ASC'}, id DESC LIMIT ${size} OFFSET ${forExport ? 0 : (page - 1) * size}`, ...p),
      total: this.db.val<number>(`SELECT count(*) ${base}`, ...p),
      page,
      size,
    };
  }

  one(u: SessionUser, e: EntityDef, id: number) {
    const a = this.auth.access(u, e);
    return (a.where !== null && this.db.get(this.selectSql(e, `t.id=? AND ${a.where}`), id)) || fail('Not found.', 404);
  }

  coerce(f: FieldDef, v: any): any {
    if (v === '' || v === null || v === undefined) return null;
    switch (f.type) {
      case 'num':
      case 'money': {
        const n = Number(v);
        if (!Number.isFinite(n)) fail(`${f.label} must be a number.`);
        if (n < 0) fail(`${f.label} cannot be negative.`);
        return f.type === 'money' ? this.db.money(n) : n;
      }
      case 'bool':
        return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v).getTime()) || new Date(v).toISOString().slice(0, 10) !== v) {
          fail(`${f.label} must be a valid date.`);
        }
        return v;
      case 'time':
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(`${f.label} must be a time such as 09:30.`);
        return v;
      case 'email':
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(`${f.label} is not a valid email address.`);
        return String(v).slice(0, 200);
      case 'phone':
        if (!/^[+\d][\d\s-]{6,17}$/.test(v)) fail(`${f.label} is not a valid phone number.`);
        return String(v);
      case 'select':
        if (!f.opts?.includes(String(v))) fail(`${f.label}: choose one of the options.`);
        return String(v);
      case 'role':
        if (!Object.hasOwn(ROLES, v)) fail('Choose a role.');
        return v;
      case 'ref':
      case 'file': {
        const n = Number(v);
        const t = f.ref || 'files';
        if (!Number.isInteger(n) || !this.db.val(`SELECT 1 FROM ${t} WHERE id=?`, n)) fail(`${f.label}: that choice no longer exists.`);
        return n;
      }
      default: {
        const s = String(v).trim();
        if (s.length > (f.type === 'long' ? 10000 : 300)) fail(`${f.label} is too long.`);
        return s || null;
      }
    }
  }

  save(u: SessionUser, e: EntityDef, id: number | null, body: Record<string, any>): number {
    const a = this.auth.access(u, e);
    const old = id ? (this.one(u, e, id), this.db.get<Record<string, any>>(`SELECT * FROM ${e.key} WHERE id=?`, id)) : null;
    const owner = old && e.ownerEdit && old[e.ownerEdit] === u.id;
    if (id ? !(a.full ? a.edit : e.ownerEdit ? owner : a.edit) : !a.create) fail('You do not have permission to do this.', 403);
    const allowed: string[] | null = a.full || owner ? null : id ? a.rule.edit || [] : a.rule.create || [];
    if (old && !a.full && a.rule && a.rule.editWhen) {
      for (const [k, v] of Object.entries(a.rule.editWhen) as Array<[string, any[]]>) {
        if (!v.includes(old[k])) fail('This can no longer be changed.');
      }
    }
    const r: Record<string, any> = old ? { ...old } : {};
    for (const f of e.fields) {
      if (f.ro || f.hidden) continue;
      if (f.name in body && (!allowed || allowed.includes(f.name))) {
        r[f.name] = this.coerce(f, body[f.name]);
        if (f.type === 'file' && r[f.name] && r[f.name] !== (old && old[f.name]) && this.db.val('SELECT owner_id FROM files WHERE id=?', r[f.name]) !== u.id) {
          fail('Attach a file you uploaded yourself.');
        }
      } else if (!old && f.type === 'select' && !f.req) {
        r[f.name] = f.opts![0];
      } else if (!old && f.type === 'bool') {
        r[f.name] = 0;
      }
    }
    if (!old && a.selfOnly && a.rule.own) {
      r[a.rule.own] = { student_id: u.student_id, employee_id: u.employee_id, assignee_id: u.employee_id }[a.rule.own as string];
      if (!r[a.rule.own]) fail('Your login is not linked to a record.');
    }
    for (const f of e.fields) {
      if (f.req && (r[f.name] === null || r[f.name] === undefined)) fail(`${f.label} is required.`);
    }
    if (e.courseScoped) {
      this.auth.ownCourse(u, r.course_id);
      if (old) this.auth.ownCourse(u, old.course_id);
    }
    return this.db.tx(() => {
      const h = this.hooks.hooks[e.key] || {};
      if (h.before) h.before(r, old, u);
      delete r.id;
      delete r.created_at;
      let nid = id as number;
      if (old) {
        delete r.created_by;
        const ch = Object.fromEntries(Object.entries(r).filter(([k, v]) => v !== old[k]));
        this.db.update(e.key, id!, ch);
        this.auth.audit(u, 'update', e.key, id!, Object.keys(ch).join(', '));
      } else {
        r.created_by = u.id;
        nid = this.db.insert(e.key, r);
        this.auth.audit(u, 'create', e.key, nid);
      }
      if (h.after) h.after(nid, r, old, u);
      return nid;
    });
  }

  remove(u: SessionUser, e: EntityDef, id: number): void {
    this.one(u, e, id);
    const a = this.auth.access(u, e);
    const old = this.db.get<Record<string, any>>(`SELECT * FROM ${e.key} WHERE id=?`, id)!;
    if (!(a.full && a.del) && !(e.ownerEdit && old[e.ownerEdit] === u.id)) fail('You do not have permission to delete this.', 403);
    if (e.courseScoped) this.auth.ownCourse(u, old.course_id);
    this.db.tx(() => {
      const h = this.hooks.hooks[e.key];
      if (h && h.remove) h.remove(old, u);
      this.db.run(`DELETE FROM ${e.key} WHERE id=?`, id);
      this.auth.audit(u, 'delete', e.key, id);
    });
    if (e.key === 'files') fs.rm(path.join(this.db.DATA, 'uploads', old.stored), { force: true }, () => {});
  }

  importRows(u: SessionUser, e: EntityDef, rows: any[]): number {
    const a = this.auth.access(u, e);
    if (!a.full || !a.create) fail('You do not have permission to import here.', 403);
    if (!Array.isArray(rows) || !rows.length || rows.length > 2000) fail('Import between 1 and 2,000 rows at a time.');
    const refs: Record<string, Map<string, number>> = {};
    return this.db.tx(() => {
      rows.forEach((raw, i) => {
        const b: Record<string, any> = {};
        for (const f of e.fields) {
          const k = Object.keys(raw).find(key => [f.name, f.label.toLowerCase()].includes(key.trim().toLowerCase()));
          if (!k) continue;
          let v: any = String(raw[k]).trim();
          if (v === '') continue;
          if (f.ref) {
            const m = (refs[f.ref] ||= new Map(
              this.db
                .all<Record<string, any>>(
                  `SELECT id, ${ENTITIES[f.ref].title} l, ${['code', 'roll_no', 'emp_no', 'name'].filter(c => ENTITIES[f.ref!].fields.some(x => x.name === c)).map((c, j) => `${c} c${j}`).join(',') || 'NULL c0'} FROM ${f.ref}`,
                )
                .flatMap(r => Object.entries(r).filter(([rk, x]) => rk !== 'id' && x).map(([, x]) => [String(x).toLowerCase(), r.id] as [string, number])),
            ));
            const id = m.get(v.toLowerCase());
            if (!id) fail(`Row ${i + 2}: "${v}" was not found for ${f.label}.`);
            v = id;
          } else if (f.type === 'bool') {
            v = /^(1|yes|true)$/i.test(v);
          }
          b[f.name] = v;
        }
        try {
          this.save(u, e, null, b);
        } catch (x) {
          const n = friendly(x);
          fail(`Row ${i + 2}: ${n.message} Nothing was imported.`);
        }
      });
      return rows.length;
    });
  }

  options(u: SessionUser, ref: string) {
    const e = ENTITIES[ref] || fail('Unknown list.', 404);
    const a = this.auth.access(u, e);
    let where = a.where;
    if (where === null || a.selfOnly) {
      if (e.pub && u.kind !== 'applicant') where = '1=1';
      else if (where === null) fail('No access.', 403);
    }
    const extra = { students: "t.status='Active'", employees: "t.status<>'Left'" }[ref];
    return this.db.all(`SELECT t.id, (${e.title.replace(/\b(id)\b/g, 't.id')}) label FROM ${ref} t WHERE ${where}${extra ? ' AND ' + extra : ''} ORDER BY label LIMIT 5000`);
  }
}
