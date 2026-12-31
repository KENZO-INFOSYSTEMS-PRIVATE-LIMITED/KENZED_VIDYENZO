import { all, get, run, val, insert, update, next, today, money } from '../core/db';
import { fail, need } from '../core/auth';

const year = () => today().slice(0, 4);
const row = (t, id, what = 'record') => get(`SELECT * FROM ${t} WHERE id=?`, Number(id) || -1) || fail(`That ${what} no longer exists.`, 404);
const positive = (n, what) => {
  n = Number(n);
  if (!Number.isFinite(n) || n <= 0) fail(`${what} must be more than zero.`);
  return n;
};
const isDate = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const date = new Date(s);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === s;
};
const countOf = (sql, ...p) => Number(val(sql, ...p) || 0);
const range = (r, a, b) => { if (r[a] && r[b] && r[b] < r[a]) fail('The end cannot be before the start.'); };

/* ---------- Shared services ---------- */
function notify(userIds: any[], title: string, body: string, link?: string) {
  for (const id of new Set(userIds.filter(Boolean))) {
    run('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', id, title, body || '', link || '');
  }
}
const studentUser = sid => val('SELECT id FROM users WHERE student_id=?', sid);
const employeeUser = eid => val('SELECT id FROM users WHERE employee_id=?', eid);
const roster = courseId => all(`SELECT s.id,s.roll_no,s.name,s.batch_id,b.name batch FROM students s JOIN batches b ON b.id=s.batch_id JOIN courses c ON c.program_id=b.program_id AND c.semester=b.semester
  WHERE c.id=? AND s.status='Active' AND b.status='Active' ORDER BY s.roll_no`, courseId);

const ledger = name => val('SELECT id FROM ledgers WHERE name=?', name) || fail(`The ledger "${name}" is missing. Add it under Accounting.`);
function post(date, kind, dr, cr, amount, narration, source, user) {
  if (!(amount > 0)) return;
  insert('vouchers', { voucher_no: next(`VCH-${year()}-`, 5), date, kind, debit_id: ledger(dr), credit_id: ledger(cr), amount: money(amount), narration, source, created_by: user && user.id });
}

function refreshInvoice(id) {
  const i = row('invoices', id, 'invoice');
  const paid = money(val('SELECT coalesce(sum(amount),0) FROM payments WHERE invoice_id=? AND reversed=0', id));
  const balance = money(i.amount - i.discount - paid);
  update('invoices', id, { paid, balance, status: balance <= 0 ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid' });
}

function invoiceStudent(fs, studentId, user) {
  if (val('SELECT 1 FROM invoices WHERE student_id=? AND fee_structure_id=?', studentId, fs.id)) return 0;
  const no = next(`INV-${year()}-`, 5);
  const id = insert('invoices', { invoice_no: no, student_id: studentId, fee_structure_id: fs.id, amount: fs.total, discount: 0, paid: 0, balance: fs.total, due_on: fs.due_on, status: fs.total > 0 ? 'Unpaid' : 'Paid', created_by: user && user.id });
  post(today(), 'Journal', 'Fees receivable', 'Fee income', fs.total, `Fee invoice ${no}`, no, user);
  notify([studentUser(studentId)], 'New fee invoice', `${no}, due ${fs.due_on}`, '#/m/fees/invoices');
  return id;
}

/* ---------- Results & clearance ---------- */
const GRADES = [[90, 'O', 10], [80, 'A+', 9], [70, 'A', 8], [60, 'B+', 7], [50, 'B', 6], [40, 'C', 5], [-1, 'F', 0]];
const grade = pct => GRADES.find(g => pct >= g[0]);

function results(studentId) {
  const rows = all(`SELECT c.id course_id,c.code,c.name,c.credits,c.semester, sum(CASE WHEN m.absent=1 THEN 0 ELSE m.marks/x.max_marks*x.weight END)*1.0/sum(x.weight)*100 pct, count(*) exams
    FROM marks m JOIN exams x ON x.id=m.exam_id JOIN courses c ON c.id=x.course_id WHERE m.student_id=? AND x.published=1 GROUP BY c.id ORDER BY c.semester,c.code`, studentId);
  const sem: any = {};
  let cr = 0, pts = 0, earned = 0;
  for (const r of rows) {
    r.pct = Math.round(r.pct * 10) / 10;
    const g = grade(r.pct);
    r.grade = g[1];
    r.points = g[2];
    const s = sem[r.semester] ||= { semester: r.semester, courses: [], credits: 0, pts: 0 };
    s.courses.push(r);
    s.credits += r.credits;
    s.pts += r.credits * r.points;
    cr += r.credits;
    pts += r.credits * r.points;
    if (r.points) earned += r.credits;
  }
  const semesters = Object.values(sem as any[]).map((s: any) => ({ semester: s.semester, courses: s.courses, credits: s.credits, sgpa: Math.round(s.pts / s.credits * 100) / 100 }));
  return { semesters, cgpa: cr ? Math.round(pts / cr * 100) / 100 : null, earned };
}

function attendancePct(studentId) {
  const r = get("SELECT count(*) n, count(*) FILTER (WHERE status IN ('Present','Late')) p FROM attendance WHERE student_id=? AND status<>'Excused'", studentId);
  return r.n ? Math.round(r.p / r.n * 1000) / 10 : null;
}

function clearance(studentId) {
  const s = get('SELECT s.*,p.credits_required,p.name program,b.name batch FROM students s JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE s.id=?', studentId) || fail('Choose a student.');
  const r = results(studentId);
  const due = money(val('SELECT coalesce(sum(balance),0) FROM invoices WHERE student_id=? AND balance>0', studentId));
  const loans = countOf("SELECT count(*) FROM loans WHERE student_id=? AND status='Issued'", studentId);
  const bed = countOf("SELECT count(*) FROM hostel_allocations WHERE student_id=? AND status='Active'", studentId);
  const cases = countOf("SELECT count(*) FROM discipline_cases WHERE student_id=? AND status<>'Closed'", studentId);
  const checks = [
    { label: 'Credits earned', ok: r.earned >= s.credits_required, detail: `${r.earned} of ${s.credits_required}` },
    { label: 'Fees cleared', ok: due <= 0, detail: due > 0 ? `₹${due.toLocaleString('en-IN')} outstanding` : 'No dues' },
    { label: 'Library books returned', ok: !loans, detail: loans ? `${loans} still issued` : 'Nothing on loan' },
    { label: 'Hostel vacated', ok: !bed, detail: bed ? 'Bed still allocated' : 'No active bed' },
    { label: 'No open disciplinary case', ok: !cases, detail: cases ? `${cases} open` : 'None open' },
  ];
  return { student: { id: s.id, name: s.name, roll_no: s.roll_no, status: s.status, program: s.program, batch: s.batch }, cgpa: r.cgpa, credits: r.earned, checks, ready: checks.every(c => c.ok), done: !!val('SELECT 1 FROM completions WHERE student_id=?', studentId) };
}

/* ---------- Audience, notices, settings ---------- */
function audience(spec) {
  if (spec === 'Everyone') return all("SELECT id FROM users WHERE active=1 AND role<>'applicant'");
  if (spec === 'Students') return all("SELECT id FROM users WHERE active=1 AND role='student'");
  if (spec === 'Staff') return all("SELECT id FROM users WHERE active=1 AND role NOT IN ('student','applicant')");
  const [k, v] = String(spec).split(':');
  if (k === 'batch') return all('SELECT u.id FROM users u JOIN students s ON s.id=u.student_id WHERE u.active=1 AND s.batch_id=?', v);
  if (k === 'role') return all('SELECT id FROM users WHERE active=1 AND role=?', v);
  fail('Choose who should receive this.');
}
const contact = uid => get('SELECT coalesce(s.email,e.email,a.email) email, coalesce(s.phone,e.phone,a.phone) phone FROM users u LEFT JOIN students s ON s.id=u.student_id LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN applications a ON a.user_id=u.id WHERE u.id=?', uid) || {};
const queue = (channel, recipient, subject, body) => recipient && insert('outbox', { channel, recipient, subject, body, status: 'Queued' });

const SETTINGS = ['institute_name', 'institute_address', 'institute_phone', 'institute_email', 'admissions_open', 'attendance_min', 'loan_days', 'loan_limit', 'fine_per_day', 'co_target', 'koha_url', 'koha_user', 'koha_password', 'gateway_url', 'gateway_token'];
const SECRET = new Set(['koha_password', 'gateway_token']);

const canSeeStudent = (u, sid) => {
  if (u.kind === 'student') {
    if (Number(sid) !== u.student_id) fail('Not allowed.', 403);
  } else {
    need(u, 'students', 1);
  }
};

function openSurveys(u) {
  if (u.kind === 'applicant') return [];
  const aud = u.kind === 'student' ? 'Students' : 'Staff';
  return all("SELECT id,title,intro,anonymous,closes_on FROM surveys s WHERE status='Open' AND audience IN ('Everyone',?) AND (closes_on IS NULL OR closes_on>=?) AND NOT EXISTS(SELECT 1 FROM survey_respondents r WHERE r.survey_id=s.id AND r.user_id=?)", aud, today(), u.id)
    .map(s => ({ ...s, questions: all('SELECT id,question,kind FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id) }));
}

export {
  year,
  row,
  positive,
  isDate,
  countOf,
  range,
  notify,
  studentUser,
  employeeUser,
  roster,
  ledger,
  post,
  refreshInvoice,
  invoiceStudent,
  GRADES,
  grade,
  results,
  attendancePct,
  clearance,
  audience,
  contact,
  queue,
  SETTINGS,
  SECRET,
  canSeeStudent,
  openSurveys,
};
