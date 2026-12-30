import { Injectable } from '@nestjs/common';
import { ENTITIES } from '@vidyenzo/shared';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { EntitiesService } from '../entities/entities.service';
import { DomainHelpers } from '../actions/helpers';
import { fail } from '../../common/errors';

@Injectable()
export class PublicService {
  private readonly applyHits = new Map<string, { n: number; at: number }>();

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly entities: EntitiesService,
    private readonly helpers: DomainHelpers,
  ) {}

  info(loopback: boolean) {
    return {
      institute: this.db.setting('institute_name'),
      open: this.db.setting('admissions_open') === '1',
      demo: this.db.setting('demo') === '1' && loopback,
      programs: this.db.all("SELECT id,code||' · '||name label FROM programs WHERE status='Active' ORDER BY name"),
    };
  }

  apply(b: Record<string, any>, ip: string) {
    if (this.db.setting('admissions_open') !== '1') fail('Admissions are closed at the moment.');
    const h = this.applyHits.get(ip) || { n: 0, at: Date.now() };
    if (Date.now() - h.at > 3600e3) {
      h.n = 0;
      h.at = Date.now();
    }
    if (h.n >= 10) fail('Too many applications from this connection. Try again later.', 429);
    this.auth.checkStrength(b.password);
    const e = ENTITIES.applications;
    const r: Record<string, any> = {};
    for (const n of ['name', 'email', 'phone', 'dob', 'gender', 'category', 'program_id', 'last_score', 'guardian_name', 'address']) {
      const f = e.fields.find(x => x.name === n)!;
      r[n] = this.entities.coerce(f, b[n]);
      if ((f.req || n === 'dob') && r[n] === null) fail(`${f.label} is required.`);
    }
    if (r.last_score > 100) fail('The previous score is a percentage, so it cannot be above 100.');
    if (this.db.val("SELECT status FROM programs WHERE id=?", r.program_id) !== 'Active') fail('This program is not taking applications.');
    if (this.applyHits.size > 10000) this.applyHits.clear();
    return this.db.tx(() => {
      const no = this.db.next(`APP-${this.db.today().slice(0, 4)}-`);
      const id = this.auth.createUser({ username: r.email, name: r.name, role: 'applicant', password: b.password }).id;
      this.db.insert('applications', { ...r, app_no: no, status: 'Submitted', user_id: id });
      this.auth.audit(null, 'apply', 'applications', null, no);
      this.helpers.notify(
        this.db.all<{ id: number }>("SELECT id FROM users WHERE role='registrar' AND active=1").map(x => x.id),
        'New application',
        `${no}: ${r.name}`,
        '#/m/admission/applications',
      );
      h.n++;
      this.applyHits.set(ip, h);
      return { app_no: no, token: this.auth.startSession(id) };
    });
  }
}
