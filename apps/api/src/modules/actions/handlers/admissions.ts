import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import type { DomainHelpers } from '../helpers';
import type { HooksService } from '../hooks';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createAdmissionsActions(db: DatabaseService, auth: AuthService, h: DomainHelpers, hooks: HooksService) {
  return {
    'enquiry.convert'(b: any, u: SessionUser) {
      auth.need(u, 'enquiries');
      const e = h.row('enquiries', b.id);
      if (e.status === 'Converted') fail('Already converted.');
      if (!e.program_id || !e.email) fail('Add an email and a program to this enquiry first.');
      const no = db.next(`APP-${h.year()}-`);
      db.insert('applications', { app_no: no, name: e.name, email: e.email, phone: e.phone, program_id: e.program_id, status: 'Submitted', enquiry_id: e.id, created_by: u.id });
      db.update('enquiries', e.id, { status: 'Converted' });
      return { message: `Application ${no} created.` };
    },
    'application.move'(b: any, u: SessionUser) {
      auth.need(u, 'admission');
      const a = h.row('applications', b.id);
      if (!['Under review', 'Shortlisted', 'Offered', 'Rejected'].includes(b.stage)) fail('Choose a stage.');
      if (['Admitted', 'Rejected'].includes(a.status)) fail(`This application is already ${a.status.toLowerCase()}.`);
      db.update('applications', a.id, { status: b.stage, remarks: b.remarks || a.remarks });
      h.notify([a.user_id], 'Application update', `Your application is now: ${b.stage}`, '#/m/applicantportal/applicant');
      h.queue('Email', a.email, `Application ${a.app_no}`, `Dear ${a.name}, your application is now: ${b.stage}.`);
      return { message: `${a.name} moved to ${b.stage}.` };
    },
    'application.admit'(b: any, u: SessionUser) {
      auth.need(u, 'admission');
      const a = h.row('applications', b.id);
      if (a.status !== 'Offered') fail('Only applicants with an offer can be admitted.');
      const batch = h.row('batches', b.batch_id, 'batch');
      if (batch.program_id !== a.program_id) fail('Choose a batch of the program they applied for.');
      if (db.val('SELECT 1 FROM students WHERE email=? COLLATE NOCASE', a.email)) fail('A student with this email already exists.');
      const s: any = {
        name: a.name,
        email: a.email,
        phone: a.phone,
        batch_id: batch.id,
        dob: a.dob,
        gender: a.gender,
        category: a.category,
        guardian_name: a.guardian_name,
        address: a.address,
        status: 'Active',
        created_by: u.id,
      };
      hooks.hooks.students.before!(s, null, u);
      const sid = db.insert('students', s);
      if (a.document_id) {
        db.insert('student_documents', { student_id: sid, title: 'Mark-sheet from application', kind: 'Mark-sheet', file_id: a.document_id, status: 'Pending' });
      }
      db.update('applications', a.id, { status: 'Admitted' });
      const login = auth.createUser({ username: s.roll_no, name: a.name, role: 'student', student_id: sid });
      if (a.user_id) {
        db.run('UPDATE users SET active=0 WHERE id=?', a.user_id);
        db.run('DELETE FROM sessions WHERE user_id=?', a.user_id);
      }
      const fs = db.get('SELECT * FROM fee_structures WHERE program_id=? AND semester=?', batch.program_id, batch.semester);
      if (fs) h.invoiceStudent(fs, sid, u);
      return { message: `${a.name} admitted as ${s.roll_no}.${fs ? ' First fee invoice created.' : ''}`, credentials: login };
    },
    'campaign.launch'(b: any, u: SessionUser) {
      auth.need(u, 'campaigns');
      const c = h.row('campaigns', b.id);
      if (!['Email', 'SMS'].includes(c.channel)) fail('Only email and SMS campaigns can be sent from here.');
      if (!c.message) fail('Write the campaign message first.');
      const list = db.all<any>("SELECT DISTINCT email,phone FROM enquiries WHERE status IN ('New','Contacted','Interested')");
      let n = 0;
      for (const e of list) if (h.queue(c.channel, c.channel === 'Email' ? e.email : e.phone, c.name, c.message)) n++;
      db.update('campaigns', c.id, { status: 'Running', sent: (c.sent || 0) + n });
      return { message: `${n} messages added to the ${c.channel} queue.` };
    },
    'campaign.report'(b: any, u: SessionUser) {
      auth.need(u, 'campaigns', 1);
      const c = h.row('campaigns', b.id);
      const r = db.get<any>("SELECT count(*) leads, coalesce(sum(status='Converted'),0) won FROM enquiries WHERE campaign_id=?", c.id);
      return {
        title: c.name,
        facts: [
          ['Leads', r.leads],
          ['Converted to applications', r.won],
          ['Conversion rate', r.leads ? Math.round((r.won / r.leads) * 100) + '%' : '–'],
          ['Spent', '₹' + (c.spent || 0).toLocaleString('en-IN')],
          ['Cost per lead', r.leads ? '₹' + Math.round((c.spent || 0) / r.leads).toLocaleString('en-IN') : '–'],
        ],
      };
    },
    pipeline(_b: any, u: SessionUser) {
      auth.need(u, 'admission', 1);
      return db.all('SELECT a.id,a.app_no,a.name,a.status,a.last_score,p.code program FROM applications a LEFT JOIN programs p ON p.id=a.program_id ORDER BY a.id DESC LIMIT 400');
    },
  };
}
