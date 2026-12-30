import { all, get, insert, update, next, today, money } from '../../core/db';
import { fail, need } from '../../core/auth';
import { year, row, positive, countOf, notify, studentUser, post, refreshInvoice, invoiceStudent } from '../helpers';

export const actions: Record<string, (b: any, u: any) => any> = {
  'fees.generate'(b, u) {
    need(u, 'fees');
    const fs = row('fee_structures', b.id);
    positive(fs.total, 'The fee total');
    const list = all("SELECT s.id FROM students s JOIN batches b ON b.id=s.batch_id WHERE b.program_id=? AND b.semester=? AND s.status='Active'", fs.program_id, fs.semester);
    const n = list.filter(s => invoiceStudent(fs, s.id, u)).length;
    return { message: n ? `${n} invoices created.` : 'Every student already has this invoice.' };
  },
  'fees.pay'(b, u) {
    need(u, 'fees');
    const i = row('invoices', b.id, 'invoice'), amount = money(positive(b.amount, 'Amount'));
    if (amount > i.balance) fail(`The balance is only ₹${i.balance.toLocaleString('en-IN')}.`);
    if (!['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'].includes(b.mode)) fail('Choose how it was paid.');
    if (b.mode !== 'Cash' && !b.reference) fail('Enter the transaction or cheque reference.');
    const no = next(`RCP-${year()}-`, 5);
    const id = insert('payments', { receipt_no: no, invoice_id: i.id, student_id: i.student_id, paid_on: today(), amount, mode: b.mode, reference: b.reference, reversed: 0, created_by: u.id });
    post(today(), 'Receipt', b.mode === 'Cash' ? 'Cash' : 'Bank', 'Fees receivable', amount, `Receipt ${no} against ${i.invoice_no}`, no, u);
    refreshInvoice(i.id);
    notify([studentUser(i.student_id)], 'Payment received', `${no}: ₹${amount.toLocaleString('en-IN')}`, '#/m/fees/payments');
    return { message: `Receipt ${no} created.`, print: `/print/receipt/${id}` };
  },
  'fees.reverse'(b, u) {
    need(u, 'fees');
    const p = row('payments', b.id, 'receipt');
    if (p.reversed) fail('Already reversed.');
    if (!b.reason) fail('Give a reason.');
    update('payments', p.id, { reversed: 1 });
    post(today(), 'Journal', 'Fees receivable', p.mode === 'Cash' ? 'Cash' : 'Bank', p.amount, `Reversal of ${p.receipt_no}: ${b.reason}`, p.receipt_no, u);
    refreshInvoice(p.invoice_id);
    return { message: `${p.receipt_no} reversed.` };
  },
  'award.approve'(b, u) {
    need(u, 'scholarship');
    const a = row('awards', b.id), s = row('schemes', a.scheme_id);
    if (a.status !== 'Applied') fail('Already decided.');
    if (s.seats && countOf("SELECT count(*) FROM awards WHERE scheme_id=? AND status='Approved'", s.id) >= s.seats) fail(`All ${s.seats} awards in this scheme are used.`);
    const i = get('SELECT * FROM invoices WHERE student_id=? AND balance>0 ORDER BY due_on,id', a.student_id);
    if (!i) fail('This student has no unpaid invoice to credit.');
    const amt = money(Math.min(a.amount, i.balance));
    update('invoices', i.id, { discount: money(i.discount + amt) });
    refreshInvoice(i.id);
    update('awards', a.id, { status: 'Approved', amount: amt, invoice_id: i.id });
    post(today(), 'Journal', 'Scholarships', 'Fees receivable', amt, `${s.name} credited to ${i.invoice_no}`, `AWARD-${a.id}`, u);
    notify([studentUser(a.student_id)], 'Scholarship approved', `${s.name}: ₹${amt.toLocaleString('en-IN')}`, '#/m/scholarship/awards');
    return { message: `₹${amt.toLocaleString('en-IN')} credited to ${i.invoice_no}.` };
  },
  'award.reject'(b, u) {
    need(u, 'scholarship');
    const a = row('awards', b.id);
    if (a.status !== 'Applied') fail('Already decided.');
    update('awards', a.id, { status: 'Rejected' });
    notify([studentUser(a.student_id)], 'Scholarship application', 'Your application was not approved.');
    return { message: 'Application rejected.' };
  },
  trial(b, u) {
    need(u, 'accounting', 1);
    const rows = all('SELECT l.name,l.kind, coalesce((SELECT sum(amount) FROM vouchers WHERE debit_id=l.id),0) dr, coalesce((SELECT sum(amount) FROM vouchers WHERE credit_id=l.id),0) cr FROM ledgers l ORDER BY l.kind,l.name')
      .map(r => { const n = money(r.dr - r.cr); return { name: r.name, kind: r.kind, debit: n > 0 ? n : 0, credit: n < 0 ? -n : 0 }; });
    return { rows, debit: money(rows.reduce((a, r) => a + r.debit, 0)), credit: money(rows.reduce((a, r) => a + r.credit, 0)) };
  },
};
