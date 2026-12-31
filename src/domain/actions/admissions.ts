import { all, get, run, val, insert, update, next } from '../../core/db';
import { fail, need, createUser } from '../../core/auth';
import { year, row, notify, invoiceStudent, queue } from '../helpers';
import hooks from '../hooks';

export const actions: Record<string, (b: any, u: any) => any> = {
  'enquiry.convert'(b, u) {
    need(u, 'enquiries');
    const e = row('enquiries', b.id);
    if (e.status === 'Converted') fail('Already converted.');
    if (!e.program_id || !e.email) fail('Add an email and a program to this enquiry first.');
    const no = next(`APP-${year()}-`);
    insert('applications', { app_no: no, name: e.name, email: e.email, phone: e.phone, program_id: e.program_id, status: 'Submitted', enquiry_id: e.id, created_by: u.id });
    update('enquiries', e.id, { status: 'Converted' });
    return { message: `Application ${no} created.` };
  },
  'application.move'(b, u) {
    need(u, 'admission');
    const a = row('applications', b.id);
    if (!['Under review', 'Shortlisted', 'Offered', 'Rejected'].includes(b.stage)) fail('Choose a stage.');
    if (['Admitted', 'Rejected'].includes(a.status)) fail(`This application is already ${a.status.toLowerCase()}.`);
    update('applications', a.id, { status: b.stage, remarks: b.remarks || a.remarks });
    notify([a.user_id], 'Application update', `Your application is now: ${b.stage}`, '#/m/applicantportal/applicant');
    queue('Email', a.email, `Application ${a.app_no}`, `Dear ${a.name}, your application is now: ${b.stage}.`);
    return { message: `${a.name} moved to ${b.stage}.` };
  },
  'application.admit'(b, u) {
    need(u, 'admission');
    const a = row('applications', b.id);
    if (a.status !== 'Offered') fail('Only applicants with an offer can be admitted.');
    const batch = row('batches', b.batch_id, 'batch');
    if (batch.program_id !== a.program_id) fail('Choose a batch of the program they applied for.');
    if (val('SELECT 1 FROM students WHERE lower(email)=lower(?)', a.email)) fail('A student with this email already exists.');
    const s: any = { name: a.name, email: a.email, phone: a.phone, batch_id: batch.id, dob: a.dob, gender: a.gender, category: a.category, guardian_name: a.guardian_name, address: a.address, status: 'Active', created_by: u.id };
    hooks.students.before(s, null, u);
    const sid = insert('students', s);
    if (a.document_id) insert('student_documents', { student_id: sid, title: 'Mark-sheet from application', kind: 'Mark-sheet', file_id: a.document_id, status: 'Pending' });
    update('applications', a.id, { status: 'Admitted' });
    const login = createUser({ username: s.roll_no, name: a.name, role: 'student', student_id: sid });
    if (a.user_id) {
      run('UPDATE users SET active=0 WHERE id=?', a.user_id);
      run('DELETE FROM sessions WHERE user_id=?', a.user_id);
    }
    const fs = get('SELECT * FROM fee_structures WHERE program_id=? AND semester=?', batch.program_id, batch.semester);
    if (fs) invoiceStudent(fs, sid, u);
    return { message: `${a.name} admitted as ${s.roll_no}.${fs ? ' First fee invoice created.' : ''}`, credentials: login };
  },
  'campaign.launch'(b, u) {
    need(u, 'campaigns');
    const c = row('campaigns', b.id);
    if (!['Email', 'SMS'].includes(c.channel)) fail('Only email and SMS campaigns can be sent from here.');
    if (!c.message) fail('Write the campaign message first.');
    const list = all("SELECT DISTINCT email,phone FROM enquiries WHERE status IN ('New','Contacted','Interested')");
    let n = 0;
    for (const e of list) if (queue(c.channel, c.channel === 'Email' ? e.email : e.phone, c.name, c.message)) n++;
    update('campaigns', c.id, { status: 'Running', sent: (c.sent || 0) + n });
    return { message: `${n} messages added to the ${c.channel} queue.` };
  },
  'campaign.report'(b, u) {
    need(u, 'campaigns', 1);
    const c = row('campaigns', b.id);
    const r = get("SELECT count(*) leads, count(*) FILTER (WHERE status='Converted') won FROM enquiries WHERE campaign_id=?", c.id);
    return {
      title: c.name,
      facts: [
        ['Leads', r.leads],
        ['Converted to applications', r.won],
        ['Conversion rate', r.leads ? Math.round(r.won / r.leads * 100) + '%' : '–'],
        ['Spent', '₹' + (c.spent || 0).toLocaleString('en-IN')],
        ['Cost per lead', r.leads ? '₹' + Math.round((c.spent || 0) / r.leads).toLocaleString('en-IN') : '–'],
      ],
    };
  },
  pipeline(b, u) {
    need(u, 'admission', 1);
    return all('SELECT a.id,a.app_no,a.name,a.status,a.last_score,p.code program FROM applications a LEFT JOIN programs p ON p.id=a.program_id ORDER BY a.id DESC LIMIT 400');
  },
};
