import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import type { DomainHelpers } from '../helpers';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createFinanceActions(db: DatabaseService, auth: AuthService, h: DomainHelpers) {
  return {
    'fees.generate'(b: any, u: SessionUser) {
      auth.need(u, 'fees');
      const fs = h.row('fee_structures', b.id);
      h.positive(fs.total, 'The fee total');
      const list = db.all<{ id: number }>(
        "SELECT s.id FROM students s JOIN batches b ON b.id=s.batch_id WHERE b.program_id=? AND b.semester=? AND s.status='Active'",
        fs.program_id,
        fs.semester,
      );
      const n = list.filter(s => h.invoiceStudent(fs, s.id, u)).length;
      return { message: n ? `${n} invoices created.` : 'Every student already has this invoice.' };
    },
    'fees.pay'(b: any, u: SessionUser) {
      auth.need(u, 'fees');
      const i = h.row('invoices', b.id, 'invoice');
      const amount = db.money(h.positive(b.amount, 'Amount'));
      if (amount > i.balance) fail(`The balance is only ₹${i.balance.toLocaleString('en-IN')}.`);
      if (!['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'].includes(b.mode)) fail('Choose how it was paid.');
      if (b.mode !== 'Cash' && !b.reference) fail('Enter the transaction or cheque reference.');
      const no = db.next(`RCP-${h.year()}-`, 5);
      const id = db.insert('payments', { receipt_no: no, invoice_id: i.id, student_id: i.student_id, paid_on: db.today(), amount, mode: b.mode, reference: b.reference, reversed: 0, created_by: u.id });
      h.post(db.today(), 'Receipt', b.mode === 'Cash' ? 'Cash' : 'Bank', 'Fees receivable', amount, `Receipt ${no} against ${i.invoice_no}`, no, u);
      h.refreshInvoice(i.id);
      h.notify([h.studentUser(i.student_id)], 'Payment received', `${no}: ₹${amount.toLocaleString('en-IN')}`, '#/m/fees/payments');
      return { message: `Receipt ${no} created.`, print: `/print/receipt/${id}` };
    },
    'fees.reverse'(b: any, u: SessionUser) {
      auth.need(u, 'fees');
      const p = h.row('payments', b.id, 'receipt');
      if (p.reversed) fail('Already reversed.');
      if (!b.reason) fail('Give a reason.');
      db.update('payments', p.id, { reversed: 1 });
      h.post(db.today(), 'Journal', 'Fees receivable', p.mode === 'Cash' ? 'Cash' : 'Bank', p.amount, `Reversal of ${p.receipt_no}: ${b.reason}`, p.receipt_no, u);
      h.refreshInvoice(p.invoice_id);
      return { message: `${p.receipt_no} reversed.` };
    },
    'award.approve'(b: any, u: SessionUser) {
      auth.need(u, 'scholarship');
      const a = h.row('awards', b.id);
      const s = h.row('schemes', a.scheme_id);
      if (a.status !== 'Applied') fail('Already decided.');
      if (s.seats && h.countOf("SELECT count(*) FROM awards WHERE scheme_id=? AND status='Approved'", s.id) >= s.seats) {
        fail(`All ${s.seats} awards in this scheme are used.`);
      }
      const i = db.get<any>('SELECT * FROM invoices WHERE student_id=? AND balance>0 ORDER BY due_on,id', a.student_id);
      if (!i) fail('This student has no unpaid invoice to credit.');
      const amt = db.money(Math.min(a.amount, i.balance));
      db.update('invoices', i.id, { discount: db.money(i.discount + amt) });
      h.refreshInvoice(i.id);
      db.update('awards', a.id, { status: 'Approved', amount: amt, invoice_id: i.id });
      h.post(db.today(), 'Journal', 'Scholarships', 'Fees receivable', amt, `${s.name} credited to ${i.invoice_no}`, `AWARD-${a.id}`, u);
      h.notify([h.studentUser(a.student_id)], 'Scholarship approved', `${s.name}: ₹${amt.toLocaleString('en-IN')}`, '#/m/scholarship/awards');
      return { message: `₹${amt.toLocaleString('en-IN')} credited to ${i.invoice_no}.` };
    },
    'award.reject'(b: any, u: SessionUser) {
      auth.need(u, 'scholarship');
      const a = h.row('awards', b.id);
      if (a.status !== 'Applied') fail('Already decided.');
      db.update('awards', a.id, { status: 'Rejected' });
      h.notify([h.studentUser(a.student_id)], 'Scholarship application', 'Your application was not approved.');
      return { message: 'Application rejected.' };
    },
    trial(_b: any, u: SessionUser) {
      auth.need(u, 'accounting', 1);
      const rows = db
        .all<any>('SELECT l.name,l.kind, coalesce((SELECT sum(amount) FROM vouchers WHERE debit_id=l.id),0) dr, coalesce((SELECT sum(amount) FROM vouchers WHERE credit_id=l.id),0) cr FROM ledgers l ORDER BY l.kind,l.name')
        .map(r => {
          const n = db.money(r.dr - r.cr);
          return { name: r.name, kind: r.kind, debit: n > 0 ? n : 0, credit: n < 0 ? -n : 0 };
        });
      return { rows, debit: db.money(rows.reduce((a, r) => a + r.debit, 0)), credit: db.money(rows.reduce((a, r) => a + r.credit, 0)) };
    },
  };
}
