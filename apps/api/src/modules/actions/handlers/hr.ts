import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import type { DomainHelpers } from '../helpers';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createHrActions(db: DatabaseService, auth: AuthService, h: DomainHelpers) {
  return {
    'leave.decide'(b: any, u: SessionUser) {
      auth.need(u, 'hr');
      const l = h.row('leaves', b.id);
      if (l.status !== 'Pending') fail('Already decided.');
      if (l.employee_id === u.employee_id && u.role !== 'admin') fail('Someone else must decide your own leave.');
      if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.');
      db.update('leaves', l.id, { status: b.decision });
      h.notify([h.employeeUser(l.employee_id)], `Leave ${b.decision.toLowerCase()}`, `${l.from_date} to ${l.to_date}`, '#/m/hr/leaves');
      return { message: `Leave ${b.decision.toLowerCase()}.` };
    },
    'payroll.run'(b: any, u: SessionUser) {
      auth.need(u, 'hr');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month || '')) fail('Choose a month.');
      if (b.month > db.today().slice(0, 7)) fail('Payroll cannot be run for a future month.');
      let n = 0;
      let total = 0;
      const last = new Date(Number(b.month.slice(0, 4)), Number(b.month.slice(5)), 0).getDate();
      for (const e of db.all<any>("SELECT * FROM employees WHERE status<>'Left' AND basic_pay>0 AND (joined_on IS NULL OR joined_on<=?)", `${b.month}-${last}`)) {
        if (db.val('SELECT 1 FROM payslips WHERE employee_id=? AND month=?', e.id, b.month)) continue;
        let unpaid = 0;
        for (const l of db.all<any>("SELECT * FROM leaves WHERE employee_id=? AND kind='Unpaid' AND status='Approved' AND from_date<=? AND to_date>=?", e.id, `${b.month}-${last}`, `${b.month}-01`)) {
          for (let d = l.from_date; d <= l.to_date; d = db.addDays(d, 1)) {
            if (d.startsWith(b.month) && new Date(d + 'T12:00:00').getDay()) unpaid++;
          }
        }
        const gross = (e.basic_pay || 0) + (e.allowances || 0);
        const net = db.money(Math.max(0, gross - (e.deductions || 0) - (gross / 30) * unpaid));
        db.insert('payslips', {
          month: b.month,
          employee_id: e.id,
          basic: e.basic_pay,
          allowances: e.allowances || 0,
          deductions: db.money((e.deductions || 0) + (gross / 30) * unpaid),
          unpaid_days: unpaid,
          net,
          status: 'Generated',
          created_by: u.id,
        });
        n++;
        total += net;
      }
      if (n) h.post(db.today(), 'Journal', 'Salaries', 'Salaries payable', total, `Payroll ${b.month} (net)`, `PAYROLL-${b.month}`, u);
      return { message: n ? `${n} payslips created, ₹${db.money(total).toLocaleString('en-IN')} net.` : 'Payslips already exist for everyone this month.' };
    },
    'payslip.pay'(b: any, u: SessionUser) {
      auth.need(u, 'hr');
      const p = h.row('payslips', b.id);
      if (p.status === 'Paid') fail('Already paid.');
      db.update('payslips', p.id, { status: 'Paid', paid_on: db.today() });
      h.post(db.today(), 'Payment', 'Salaries payable', 'Bank', p.net, `Salary ${p.month}`, `PAYSLIP-${p.id}`, u);
      return { message: 'Marked as paid.' };
    },
  };
}
