import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';

export const GRADES: Array<[number, string, number]> = [
  [90, 'O', 10],
  [80, 'A+', 9],
  [70, 'A', 8],
  [60, 'B+', 7],
  [50, 'B', 6],
  [40, 'C', 5],
  [-1, 'F', 0],
];

export const SETTINGS = [
  'institute_name',
  'institute_address',
  'institute_phone',
  'institute_email',
  'admissions_open',
  'attendance_min',
  'loan_days',
  'loan_limit',
  'fine_per_day',
  'co_target',
  'koha_url',
  'koha_user',
  'koha_password',
  'gateway_url',
  'gateway_token',
];

export const SECRET = new Set(['koha_password', 'gateway_token']);

@Injectable()
export class DomainHelpers {
  constructor(
    public readonly db: DatabaseService,
    public readonly auth: AuthService,
  ) {}

  year(): string {
    return this.db.today().slice(0, 4);
  }

  row(t: string, id: unknown, what = 'record'): any {
    return this.db.get(`SELECT * FROM ${t} WHERE id=?`, Number(id) || -1) || fail(`That ${what} no longer exists.`, 404);
  }

  positive(n: unknown, what: string): number {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) fail(`${what} must be more than zero.`);
    return v;
  }

  isDate(s: unknown): boolean {
    const value = String(s || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  countOf(sql: string, ...p: any[]): number {
    return Number(this.db.val(sql, ...p) || 0);
  }

  range(r: Record<string, any>, a: string, b: string): void {
    if (r[a] && r[b] && r[b] < r[a]) fail('The end cannot be before the start.');
  }

  notify(userIds: Array<number | null | undefined>, title: string, body?: string, link?: string): void {
    for (const id of new Set(userIds.filter(Boolean) as number[])) {
      this.db.run('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', id, title, body || '', link || '');
    }
  }

  studentUser(sid: number): number | undefined {
    return this.db.val<number>('SELECT id FROM users WHERE student_id=?', sid);
  }

  employeeUser(eid: number): number | undefined {
    return this.db.val<number>('SELECT id FROM users WHERE employee_id=?', eid);
  }

  roster(courseId: number): any[] {
    return this.db.all(
      `SELECT s.id,s.roll_no,s.name,s.batch_id,b.name batch FROM students s
       JOIN batches b ON b.id=s.batch_id
       JOIN courses c ON c.program_id=b.program_id AND c.semester=b.semester
       WHERE c.id=? AND s.status='Active' AND b.status='Active' ORDER BY s.roll_no`,
      courseId,
    );
  }

  ledger(name: string): number {
    return this.db.val<number>('SELECT id FROM ledgers WHERE name=?', name) || fail(`The ledger "${name}" is missing. Add it under Accounting.`);
  }

  post(date: string, kind: string, dr: string, cr: string, amount: number, narration: string, source: string, user?: Partial<SessionUser> | null): void {
    if (!(amount > 0)) return;
    this.db.insert('vouchers', {
      voucher_no: this.db.next(`VCH-${this.year()}-`, 5),
      date,
      kind,
      debit_id: this.ledger(dr),
      credit_id: this.ledger(cr),
      amount: this.db.money(amount),
      narration,
      source,
      created_by: user && user.id,
    });
  }

  refreshInvoice(id: number): void {
    const i = this.row('invoices', id, 'invoice');
    const paid = this.db.money(this.db.val<number>('SELECT coalesce(sum(amount),0) FROM payments WHERE invoice_id=? AND reversed=0', id));
    const balance = this.db.money(i.amount - i.discount - paid);
    this.db.update('invoices', id, { paid, balance, status: balance <= 0 ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid' });
  }

  invoiceStudent(fs: any, studentId: number, user?: Partial<SessionUser> | null): number {
    if (this.db.val('SELECT 1 FROM invoices WHERE student_id=? AND fee_structure_id=?', studentId, fs.id)) return 0;
    const no = this.db.next(`INV-${this.year()}-`, 5);
    const id = this.db.insert('invoices', {
      invoice_no: no,
      student_id: studentId,
      fee_structure_id: fs.id,
      amount: fs.total,
      discount: 0,
      paid: 0,
      balance: fs.total,
      due_on: fs.due_on,
      status: fs.total > 0 ? 'Unpaid' : 'Paid',
      created_by: user && user.id,
    });
    this.post(this.db.today(), 'Journal', 'Fees receivable', 'Fee income', fs.total, `Fee invoice ${no}`, no, user);
    this.notify([this.studentUser(studentId)], 'New fee invoice', `${no}, due ${fs.due_on}`, '#/m/fees/invoices');
    return id;
  }

  grade(pct: number): [number, string, number] {
    return GRADES.find(g => pct >= g[0])!;
  }

  results(studentId: number) {
    const rows = this.db.all<any>(
      `SELECT c.id course_id,c.code,c.name,c.credits,c.semester,
        sum(CASE WHEN m.absent=1 THEN 0 ELSE m.marks/x.max_marks*x.weight END)*1.0/sum(x.weight)*100 pct, count(*) exams
       FROM marks m JOIN exams x ON x.id=m.exam_id JOIN courses c ON c.id=x.course_id
       WHERE m.student_id=? AND x.published=1 GROUP BY c.id ORDER BY c.semester,c.code`,
      studentId,
    );
    const sem: Record<number, any> = {};
    let cr = 0;
    let pts = 0;
    let earned = 0;
    for (const r of rows) {
      r.pct = Math.round(r.pct * 10) / 10;
      const g = this.grade(r.pct);
      r.grade = g[1];
      r.points = g[2];
      const s = (sem[r.semester] ||= { semester: r.semester, courses: [], credits: 0, pts: 0 });
      s.courses.push(r);
      s.credits += r.credits;
      s.pts += r.credits * r.points;
      cr += r.credits;
      pts += r.credits * r.points;
      if (r.points) earned += r.credits;
    }
    const semesters = Object.values(sem).map((s: any) => ({
      semester: s.semester,
      courses: s.courses,
      credits: s.credits,
      sgpa: Math.round((s.pts / s.credits) * 100) / 100,
    }));
    return { semesters, cgpa: cr ? Math.round((pts / cr) * 100) / 100 : null, earned };
  }

  attendancePct(studentId: number): number | null {
    const r = this.db.get<{ n: number; p: number }>(
      "SELECT count(*) n, sum(status IN ('Present','Late')) p FROM attendance WHERE student_id=? AND status<>'Excused'",
      studentId,
    )!;
    return r.n ? Math.round((r.p / r.n) * 1000) / 10 : null;
  }

  clearance(studentId: number) {
    const s =
      this.db.get<any>(
        'SELECT s.*,p.credits_required,p.name program,b.name batch FROM students s JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE s.id=?',
        studentId,
      ) || fail('Choose a student.');
    const r = this.results(studentId);
    const due = this.db.money(this.db.val<number>('SELECT coalesce(sum(balance),0) FROM invoices WHERE student_id=? AND balance>0', studentId));
    const loans = this.countOf("SELECT count(*) FROM loans WHERE student_id=? AND status='Issued'", studentId);
    const bed = this.countOf("SELECT count(*) FROM hostel_allocations WHERE student_id=? AND status='Active'", studentId);
    const cases = this.countOf("SELECT count(*) FROM discipline_cases WHERE student_id=? AND status<>'Closed'", studentId);
    const checks = [
      { label: 'Credits earned', ok: r.earned >= s.credits_required, detail: `${r.earned} of ${s.credits_required}` },
      { label: 'Fees cleared', ok: due <= 0, detail: due > 0 ? `₹${due.toLocaleString('en-IN')} outstanding` : 'No dues' },
      { label: 'Library books returned', ok: !loans, detail: loans ? `${loans} still issued` : 'Nothing on loan' },
      { label: 'Hostel vacated', ok: !bed, detail: bed ? 'Bed still allocated' : 'No active bed' },
      { label: 'No open disciplinary case', ok: !cases, detail: cases ? `${cases} open` : 'None open' },
    ];
    return {
      student: { id: s.id, name: s.name, roll_no: s.roll_no, status: s.status, program: s.program, batch: s.batch },
      cgpa: r.cgpa,
      credits: r.earned,
      checks,
      ready: checks.every(c => c.ok),
      done: !!this.db.val('SELECT 1 FROM completions WHERE student_id=?', studentId),
    };
  }

  audience(spec: string): Array<{ id: number }> {
    if (spec === 'Everyone') return this.db.all("SELECT id FROM users WHERE active=1 AND role<>'applicant'");
    if (spec === 'Students') return this.db.all("SELECT id FROM users WHERE active=1 AND role='student'");
    if (spec === 'Staff') return this.db.all("SELECT id FROM users WHERE active=1 AND role NOT IN ('student','applicant')");
    const [k, v] = String(spec).split(':');
    if (k === 'batch') return this.db.all('SELECT u.id FROM users u JOIN students s ON s.id=u.student_id WHERE u.active=1 AND s.batch_id=?', v);
    if (k === 'role') return this.db.all('SELECT id FROM users WHERE active=1 AND role=?', v);
    fail('Choose who should receive this.');
  }

  contact(uid: number): { email?: string; phone?: string } {
    return (
      this.db.get(
        'SELECT coalesce(s.email,e.email,a.email) email, coalesce(s.phone,e.phone,a.phone) phone FROM users u LEFT JOIN students s ON s.id=u.student_id LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN applications a ON a.user_id=u.id WHERE u.id=?',
        uid,
      ) || {}
    );
  }

  queue(channel: string, recipient: string | undefined | null, subject: string, body: string) {
    return recipient && this.db.insert('outbox', { channel, recipient, subject, body, status: 'Queued' });
  }

  canSeeStudent(u: SessionUser, sid: number): void {
    if (u.kind === 'student') {
      if (Number(sid) !== u.student_id) fail('Not allowed.', 403);
    } else {
      this.auth.need(u, 'students', 1);
    }
  }

  openSurveys(u: SessionUser): any[] {
    if (u.kind === 'applicant') return [];
    const aud = u.kind === 'student' ? 'Students' : 'Staff';
    return this.db
      .all(
        "SELECT id,title,intro,anonymous,closes_on FROM surveys s WHERE status='Open' AND audience IN ('Everyone',?) AND (closes_on IS NULL OR closes_on>=?) AND NOT EXISTS(SELECT 1 FROM survey_respondents r WHERE r.survey_id=s.id AND r.user_id=?)",
        aud,
        this.db.today(),
        u.id,
      )
      .map(s => ({ ...s, questions: this.db.all('SELECT id,question,kind FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id) }));
  }
}
