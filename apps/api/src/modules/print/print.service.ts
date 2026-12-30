import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { DomainHelpers } from '../actions/helpers';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';

const h = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rs = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (s: string) => (s ? new Date(s + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const facts = (a: Array<[string, any]>) => `<dl>${a.map(([k, v]) => `<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`).join('')}</dl>`;

const WORDS: Record<string, (s: any) => string> = {
  Bonafide: s => `is a bonafide student of this institution, enrolled in ${s.program} (${s.batch}).`,
  Character: s => `has been a student of this institution in ${s.program} (${s.batch}) and, to the best of our knowledge, bears a good moral character.`,
  Transfer: s => `was a student of this institution in ${s.program} (${s.batch}). All dues have been cleared and the institution has no objection to admission elsewhere.`,
  'Course completion': s => `has completed the prescribed course of study in ${s.program}.`,
  'Fee paid': s => `is enrolled in ${s.program} (${s.batch}) and has no fees outstanding on the date of this certificate.`,
  'Provisional degree': s => `has fulfilled all requirements of ${s.program} and is provisionally eligible for its award.`,
};

@Injectable()
export class PrintService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly helpers: DomainHelpers,
  ) {}

  private page(title: string, body: string, cls = '', bar = true): string {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${h(title)}</title><link rel="stylesheet" href="/css/print.css"></head><body>
${bar ? '<div class="bar"><button id="print">Print or save as PDF</button></div>' : ''}<main class="${cls}"><header><b>${h(this.db.setting('institute_name'))}</b><span>${h(this.db.setting('institute_address'))}</span><span>${h([this.db.setting('institute_phone'), this.db.setting('institute_email')].filter(Boolean).join(' · '))}</span></header>${body}</main><script src="/js/print.js"></script></body></html>`;
  }

  private student(id: number): any {
    return (
      this.db.get(
        'SELECT s.*,b.name batch,b.semester,p.name program FROM students s JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE s.id=?',
        id,
      ) || fail('Not found.', 404)
    );
  }

  private own(u: SessionUser, sid: number, mod: string): void {
    if (u.kind === 'student' ? u.student_id !== sid : this.auth.level(u, mod) < 1) {
      fail('You do not have access to this document.', 403);
    }
  }

  render(u: SessionUser, kind: string, id: number): string {
    if (kind === 'receipt') {
      const p = this.db.get<any>('SELECT p.*,i.invoice_no,i.balance FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.id=?', id) || fail('Not found.', 404);
      this.own(u, p.student_id, 'fees');
      const s = this.student(p.student_id);
      return this.page(
        p.receipt_no,
        `<h1>Fee receipt</h1>${p.reversed ? '<p class="void">Reversed: this receipt is not valid</p>' : ''}${facts([['Receipt no.', p.receipt_no], ['Date', day(p.paid_on)], ['Student', `${s.name} (${s.roll_no})`], ['Program', s.program], ['Against invoice', p.invoice_no], ['Paid by', p.mode + (p.reference ? `, ref. ${p.reference}` : '')]])}<p class="total"><span>Amount received</span><b>${rs(p.amount)}</b></p><p>Balance on this invoice: ${rs(p.balance)}</p><footer><span>Accounts office</span></footer>`,
      );
    }
    if (kind === 'certificate') {
      const c = this.db.get<any>('SELECT * FROM certificates WHERE id=?', id) || fail('Not found.', 404);
      this.own(u, c.student_id, 'certificates');
      if (c.status !== 'Issued') fail('This certificate has not been issued.');
      const s = this.student(c.student_id);
      return this.page(
        c.serial,
        `<h1>${h(c.kind)} certificate</h1><p class="ref">No. ${h(c.serial)} · ${day(c.issued_on)}</p><p class="lead">This is to certify that <b>${h(s.name)}</b>, roll number <b>${h(s.roll_no)}</b>, ${h(WORDS[c.kind](s))}</p>${c.purpose ? `<p>Issued for: ${h(c.purpose)}.</p>` : ''}<footer><span>Verification code<br><b>${h(c.verify_code)}</b></span><span>Registrar</span></footer>`,
        'cert',
      );
    }
    if (kind === 'marksheet') {
      this.own(u, id, 'exams');
      const s = this.student(id);
      const r = this.helpers.results(id);
      return this.page(
        `Mark-sheet ${s.roll_no}`,
        `<h1>Statement of marks</h1>${facts([['Student', s.name], ['Roll no.', s.roll_no], ['Program', s.program], ['CGPA', r.cgpa ?? '–']])}${r.semesters.map((x: any) => `<h2>Semester ${x.semester}</h2><table><tr><th>Code</th><th>Course</th><th>Credits</th><th>Marks %</th><th>Grade</th><th>Points</th></tr>${x.courses.map((c: any) => `<tr><td>${h(c.code)}</td><td>${h(c.name)}</td><td>${c.credits}</td><td>${c.pct}</td><td>${c.grade}</td><td>${c.points}</td></tr>`).join('')}<tr class="sum"><td colspan="2">SGPA ${x.sgpa}</td><td>${x.credits}</td><td colspan="3"></td></tr></table>`).join('') || '<p>No published results yet.</p>'}<p class="small">Grades: O 90+, A+ 80+, A 70+, B+ 60+, B 50+, C 40+, F below 40. Percentages use the published exams only.</p><footer><span>Printed ${day(this.db.today())}</span><span>Controller of examinations</span></footer>`,
      );
    }
    if (kind === 'payslip') {
      const p = this.db.get<any>('SELECT p.*,e.name,e.emp_no,e.designation FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.id=?', id) || fail('Not found.', 404);
      if (p.employee_id !== u.employee_id) this.auth.need(u, 'hr', 1);
      return this.page(
        `Payslip ${p.month}`,
        `<h1>Payslip, ${h(new Date(p.month + '-15').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }))}</h1>${facts([['Employee', `${p.name} (${p.emp_no})`], ['Designation', p.designation], ['Status', p.status + (p.paid_on ? ` on ${day(p.paid_on)}` : '')], ['Unpaid leave days', p.unpaid_days]])}<table><tr><th>Item</th><th>Amount</th></tr><tr><td>Basic pay</td><td>${rs(p.basic)}</td></tr><tr><td>Allowances</td><td>${rs(p.allowances)}</td></tr><tr><td>Deductions, including unpaid leave</td><td>−${rs(p.deductions)}</td></tr></table><p class="total"><span>Net pay</span><b>${rs(p.net)}</b></p><p class="small">Statutory deductions (PF, ESI, TDS) are not calculated separately; they are part of the deductions entered on the employee record.</p>`,
      );
    }
    if (kind === 'idcard') {
      this.auth.need(u, 'students', 1);
      const s = this.student(id);
      return this.page(
        `ID ${s.roll_no}`,
        `<div class="photo">${h(s.name.split(' ').map((x: string) => x[0]).slice(0, 2).join(''))}</div><h1>${h(s.name)}</h1>${facts([['Roll no.', s.roll_no], ['Program', s.program], ['Batch', s.batch], ['Blood group', s.blood_group || 'Unknown'], ['Emergency', s.guardian_phone || '–']])}`,
        'idcard',
      );
    }
    fail('Unknown document.', 404);
  }

  verify(code: string): string {
    const c =
      /^[0-9A-Fa-f]{12}$/.test(code) &&
      this.db.get<any>(
        "SELECT c.*,s.name,s.roll_no FROM certificates c JOIN students s ON s.id=c.student_id WHERE c.verify_code=? AND c.status='Issued'",
        code.toUpperCase(),
      );
    return this.page(
      'Certificate check',
      c
        ? `<h1>This certificate is genuine</h1>${facts([['Certificate', `${c.kind} (${c.serial})`], ['Issued to', `${c.name}, ${c.roll_no}`], ['Issued on', day(c.issued_on)]])}`
        : '<h1>No certificate matches this code</h1><p>Check the 12-character code printed on the certificate and try again.</p>',
      '',
      false,
    );
  }

  tally(from?: string | null, to?: string | null): string {
    const ok = (d?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const f = ok(from) ? from! : this.db.addDays(this.db.today(), -30);
    const t = ok(to) ? to! : this.db.today();
    const G: Record<string, string> = { Asset: 'Current Assets', Liability: 'Current Liabilities', Income: 'Direct Incomes', Expense: 'Indirect Expenses' };
    const led = this.db.all<any>('SELECT * FROM ledgers').map(
      l => `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${h(l.name)}" ACTION="Create"><NAME>${h(l.name)}</NAME><PARENT>${h(l.tally_group || G[l.kind])}</PARENT></LEDGER></TALLYMESSAGE>`,
    );
    const v = this.db
      .all<any>('SELECT v.*,d.name dr,c.name cr FROM vouchers v JOIN ledgers d ON d.id=v.debit_id JOIN ledgers c ON c.id=v.credit_id WHERE v.date BETWEEN ? AND ? ORDER BY v.id', f, t)
      .map(x => {
        const line = (n: string, pos: string, a: number) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${h(n)}</LEDGERNAME><ISDEEMEDPOSITIVE>${pos}</ISDEEMEDPOSITIVE><AMOUNT>${a.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
        return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${h(x.kind)}" ACTION="Create"><DATE>${x.date.replace(/-/g, '')}</DATE><VOUCHERTYPENAME>${h(x.kind)}</VOUCHERTYPENAME><VOUCHERNUMBER>${h(x.voucher_no)}</VOUCHERNUMBER><NARRATION>${h(x.narration)}</NARRATION>${line(x.dr, 'Yes', -x.amount)}${line(x.cr, 'No', x.amount)}</VOUCHER></TALLYMESSAGE>`;
      });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${[...led, ...v].join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  }
}
