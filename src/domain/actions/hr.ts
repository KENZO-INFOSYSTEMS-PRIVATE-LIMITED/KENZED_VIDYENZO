import { all, val, insert, update, today, addDays, money } from '../../core/db';
import { fail, need } from '../../core/auth';
import { row, notify, employeeUser, post } from '../helpers';

export const actions: Record<string, (b: any, u: any) => any> = {
  'leave.decide'(b, u) {
    need(u, 'hr');
    const l = row('leaves', b.id);
    if (l.status !== 'Pending') fail('Already decided.');
    if (l.employee_id === u.employee_id && u.role !== 'admin') fail('Someone else must decide your own leave.');
    if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.');
    update('leaves', l.id, { status: b.decision });
    notify([employeeUser(l.employee_id)], `Leave ${b.decision.toLowerCase()}`, `${l.from_date} to ${l.to_date}`, '#/m/hr/leaves');
    return { message: `Leave ${b.decision.toLowerCase()}.` };
  },
  'payroll.run'(b, u) {
    need(u, 'hr');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month || '')) fail('Choose a month.');
    if (b.month > today().slice(0, 7)) fail('Payroll cannot be run for a future month.');
    let n = 0;
    let total = 0;
    const last = new Date(Number(b.month.slice(0, 4)), Number(b.month.slice(5)), 0).getDate();
    for (const e of all("SELECT * FROM employees WHERE status<>'Left' AND basic_pay>0 AND (joined_on IS NULL OR joined_on<=?)", `${b.month}-${last}`)) {
      if (val('SELECT 1 FROM payslips WHERE employee_id=? AND month=?', e.id, b.month)) continue;
      let unpaid = 0; // unpaid working days falling inside this month
      for (const l of all("SELECT * FROM leaves WHERE employee_id=? AND kind='Unpaid' AND status='Approved' AND from_date<=? AND to_date>=?", e.id, `${b.month}-${last}`, `${b.month}-01`)) {
        for (let d = l.from_date; d <= l.to_date; d = addDays(d, 1)) {
          if (d.startsWith(b.month) && new Date(d + 'T12:00:00').getDay()) unpaid++;
        }
      }
      const gross = (e.basic_pay || 0) + (e.allowances || 0);
      const net = money(Math.max(0, gross - (e.deductions || 0) - gross / 30 * unpaid));
      insert('payslips', { month: b.month, employee_id: e.id, basic: e.basic_pay, allowances: e.allowances || 0, deductions: money((e.deductions || 0) + gross / 30 * unpaid), unpaid_days: unpaid, net, status: 'Generated', created_by: u.id });
      n++;
      total += net;
    }
    if (n) post(today(), 'Journal', 'Salaries', 'Salaries payable', total, `Payroll ${b.month} (net)`, `PAYROLL-${b.month}`, u);
    return { message: n ? `${n} payslips created, ₹${money(total).toLocaleString('en-IN')} net.` : 'Payslips already exist for everyone this month.' };
  },
  'payslip.pay'(b, u) {
    need(u, 'hr');
    const p = row('payslips', b.id);
    if (p.status === 'Paid') fail('Already paid.');
    update('payslips', p.id, { status: 'Paid', paid_on: today() });
    post(today(), 'Payment', 'Salaries payable', 'Bank', p.net, `Salary ${p.month}`, `PAYSLIP-${p.id}`, u);
    return { message: 'Marked as paid.' };
  },
};
