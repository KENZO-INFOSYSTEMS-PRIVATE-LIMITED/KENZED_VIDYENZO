'use strict';
/* Business rules: `hooks` run around generic saves, `actions` are named operations. Every action checks its own permission. */
const crypto = require('node:crypto');
const { all, get, run, val, tx, insert, update, setting, setSetting, next, today, now, addDays, money } = require('./db');
const { fail, need, level, createUser, setPassword, tempPassword, audit, ownCourse, access } = require('./auth');
const { ENTITIES, MODULES, ROLES } = require('./model');

const year = () => today().slice(0, 4);
const row = (t, id, what = 'record') => get(`SELECT * FROM ${t} WHERE id=?`, Number(id) || -1) || fail(`That ${what} no longer exists.`, 404);
const positive = (n, what) => { n = Number(n); if (!Number.isFinite(n) || n <= 0) fail(`${what} must be more than zero.`); return n; };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s));
const countOf = (sql, ...p) => Number(val(sql, ...p) || 0);

/* ---------- Shared services ---------- */
function notify(userIds, title, body, link) {
  for (const id of new Set(userIds.filter(Boolean))) run('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', id, title, body || '', link || '');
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

/* ---------- Results ---------- */
const GRADES = [[90, 'O', 10], [80, 'A+', 9], [70, 'A', 8], [60, 'B+', 7], [50, 'B', 6], [40, 'C', 5], [-1, 'F', 0]];
const grade = pct => GRADES.find(g => pct >= g[0]);
function results(studentId) {
  const rows = all(`SELECT c.id course_id,c.code,c.name,c.credits,c.semester, sum(CASE WHEN m.absent=1 THEN 0 ELSE m.marks/x.max_marks*x.weight END)*1.0/sum(x.weight)*100 pct, count(*) exams
    FROM marks m JOIN exams x ON x.id=m.exam_id JOIN courses c ON c.id=x.course_id WHERE m.student_id=? AND x.published=1 GROUP BY c.id ORDER BY c.semester,c.code`, studentId);
  const sem = {};
  let cr = 0, pts = 0, earned = 0;
  for (const r of rows) {
    r.pct = Math.round(r.pct * 10) / 10;
    const g = grade(r.pct); r.grade = g[1]; r.points = g[2];
    const s = sem[r.semester] ||= { semester: r.semester, courses: [], credits: 0, pts: 0 };
    s.courses.push(r); s.credits += r.credits; s.pts += r.credits * r.points;
    cr += r.credits; pts += r.credits * r.points; if (r.points) earned += r.credits;
  }
  const semesters = Object.values(sem).map(s => ({ semester: s.semester, courses: s.courses, credits: s.credits, sgpa: Math.round(s.pts / s.credits * 100) / 100 }));
  return { semesters, cgpa: cr ? Math.round(pts / cr * 100) / 100 : null, earned };
}
function attendancePct(studentId) {
  const r = get("SELECT count(*) n, sum(status IN ('Present','Late')) p FROM attendance WHERE student_id=? AND status<>'Excused'", studentId);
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

/* ---------- Hooks: before(row, old, user) may change or reject the row; after(id, row, old, user) ---------- */
const range = (r, a, b) => { if (r[a] && r[b] && r[b] < r[a]) fail('The end cannot be before the start.'); };
const hooks = {
  academic_years: { before: r => range(r, 'starts_on', 'ends_on'), after: (id, r) => { if (r.status === 'Current') run("UPDATE academic_years SET status='Closed' WHERE status='Current' AND id<>?", id); } },
  calendar_entries: { before: r => range(r, 'starts_on', 'ends_on') },
  timetable_slots: {
    before(r, old) {
      if (r.end_time <= r.start_time) fail('The class must end after it starts.');
      const c = row('courses', r.course_id), b = row('batches', r.batch_id);
      if (c.program_id !== b.program_id) fail(`${c.code} does not belong to the program of batch ${b.name}.`);
      const x = get(`SELECT * FROM timetable_slots WHERE day=? AND start_time<? AND end_time>? AND id<>? AND (batch_id=? OR faculty_id=? OR room_id=?)`, r.day, r.end_time, r.start_time, old ? old.id : -1, r.batch_id, r.faculty_id, r.room_id);
      if (x) fail(`Clash on ${r.day} ${x.start_time}–${x.end_time}: ${x.batch_id === r.batch_id ? 'this batch already has a class' : x.faculty_id === r.faculty_id ? 'this teacher is already in class' : 'this room is already in use'}.`);
    },
  },
  students: {
    before(r, old) {
      if (!old) { const b = get('SELECT b.*,p.code FROM batches b JOIN programs p ON p.id=b.program_id WHERE b.id=?', r.batch_id); r.roll_no = next(`${b.code}${year().slice(2)}`, 3); r.admitted_on ||= today(); }
      if (!old || old.batch_id !== r.batch_id) {
        const b = row('batches', r.batch_id);
        if (b.capacity && countOf("SELECT count(*) FROM students WHERE batch_id=? AND status='Active'", b.id) >= b.capacity) fail(`Batch ${b.name} is full (${b.capacity}).`);
      }
    },
  },
  employees: { before(r, old) { if (!old) r.emp_no = next('EMP', 4); if (r.bank_account && !/^\d{4}$/.test(r.bank_account)) fail('Store only the last 4 digits of the bank account.'); } },
  applications: { before(r, old) { if (!old) { r.app_no = next(`APP-${year()}-`); r.status = 'Submitted'; } } },
  fee_structures: { before(r) { r.total = money(['tuition', 'lab', 'library', 'exam', 'other'].reduce((a, k) => a + (r[k] || 0), 0)); for (const k of ['tuition', 'lab', 'library', 'exam', 'other']) if (r[k] < 0) fail('Fee amounts cannot be negative.'); } },
  exams: {
    before(r, old) {
      if (old && old.published) fail('This result is published, so the exam can no longer be changed.');
      positive(r.max_marks, 'Maximum marks'); positive(r.weight, 'Weight');
      if (old && countOf('SELECT count(*) FROM marks WHERE exam_id=? AND marks>?', old.id, r.max_marks)) fail('Some marks already entered are above this maximum.');
      const w = countOf('SELECT coalesce(sum(weight),0) FROM exams WHERE course_id=? AND id<>?', r.course_id, old ? old.id : -1);
      if (w + r.weight > 100) fail(`Exam weights for a course cannot pass 100%. ${100 - w}% is left.`);
    },
    remove(old) { if (old.published) fail('A published exam cannot be deleted.'); },
  },
  assignments: { before: r => { positive(r.max_marks, 'Maximum marks'); }, after(id, r, old) { if (!old) notify(roster(r.course_id).map(s => studentUser(s.id)), 'New assignment', `${r.title}, due ${r.due_on}`, '#/m/assignments/assignments'); } },
  submissions: {
    before(r, old) {
      if (old) return;
      const a = row('assignments', r.assignment_id);
      if (!roster(a.course_id).some(s => s.id === r.student_id)) fail('This assignment is not for your batch.');
      if (!r.answer && !r.file_id) fail('Write an answer or attach a file.');
      r.submitted_on = today(); r.status = today() > a.due_on ? 'Late' : 'Submitted';
    },
  },
  outcomes: { before(r) { if (r.kind === 'CO' ? !r.course_id : !r.program_id) fail(r.kind === 'CO' ? 'A course outcome needs a course.' : 'A program outcome needs a program.'); } },
  outcome_map: { before(r) { if (row('outcomes', r.co_id).kind !== 'CO' || row('outcomes', r.po_id).kind === 'CO') fail('Map a course outcome (CO) to a program outcome (PO or PSO).'); } },
  exam_outcomes: { before(r) { const o = row('outcomes', r.co_id), x = row('exams', r.exam_id); if (o.kind !== 'CO' || o.course_id !== x.course_id) fail('The outcome must be a CO of the same course as the exam.'); } },
  certificates: { before(r, old) { if (!old) { r.status = 'Requested'; r.serial = null; } else if (old.status === 'Issued') fail('An issued certificate cannot be changed.'); } },
  student_documents: { before(r, old, u) { if (!old) r.status = 'Pending'; if (r.file_id && u.kind === 'student' && val('SELECT owner_id FROM files WHERE id=?', r.file_id) !== u.id) fail('Attach your own file.'); } },
  grievances: { after(id, r, old) { if (old && old.status !== r.status) notify([r.student_id && studentUser(r.student_id), r.employee_id && employeeUser(r.employee_id)], 'Grievance updated', `${r.subject}: ${r.status}`, '#/m/grievance/grievances'); if (r.assigned_to_id && (!old || old.assigned_to_id !== r.assigned_to_id)) notify([employeeUser(r.assigned_to_id)], 'Grievance assigned to you', r.subject, '#/m/grievance/grievances'); } },
  drive_applications: {
    before(r, old, u) {
      if (old || u.kind !== 'student') return;
      const d = row('drives', r.drive_id, 'drive');
      if (d.status !== 'Open') fail('This drive is closed.');
      const c = results(r.student_id).cgpa;
      if (d.min_cgpa && (c === null || c < d.min_cgpa)) fail(`This drive needs a CGPA of ${d.min_cgpa}. Yours is ${c ?? 'not available yet'}.`);
      r.status = 'Applied';
    },
  },
  awards: { before(r, old) { if (old) return; const s = row('schemes', r.scheme_id); if (s.status !== 'Open' || (s.closes_on && s.closes_on < today())) fail('This scheme is closed.'); r.status = 'Applied'; r.amount = s.amount; } },
  contributions: { before: r => { positive(r.amount, 'Amount'); }, after: (id, r, old, u) => post(r.received_on, 'Receipt', r.mode === 'Cash' ? 'Cash' : 'Bank', 'Alumni contributions', r.amount, 'Alumni contribution', `CONTRIB-${id}`, u) },
  elections: { before(r, old) { if (!old) { r.status = 'Draft'; r.turnout = 0; } else if (old.status !== 'Draft') fail('This election has started and can no longer be changed.'); }, remove(old) { if (old.status !== 'Draft') fail('Only draft elections can be deleted.'); } },
  candidates: { before(r, old) { if (row('elections', r.election_id).status !== 'Draft') fail('Voting has started, so candidates are locked.'); if (!old) r.votes = 0; }, remove(old) { if (row('elections', old.election_id).status !== 'Draft') fail('Voting has started, so candidates are locked.'); } },
  survey_questions: { before(r) { if (countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', r.survey_id)) fail('People have already responded, so the questions are locked.'); }, remove(old) { if (countOf('SELECT count(*) FROM survey_answers WHERE question_id=?', old.id)) fail('This question already has answers.'); } },
  surveys: { before(r, old) { if (old && old.anonymous !== r.anonymous && countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', old.id)) fail('Anonymity cannot change once people have responded.'); }, remove(old) { if (countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', old.id)) fail('This survey has responses. Close it instead.'); } },
  leaves: {
    before(r, old) {
      range(r, 'from_date', 'to_date');
      if (old && old.status !== 'Pending') fail('This request has already been decided.');
      let n = 0; for (let d = r.from_date; d <= r.to_date; d = addDays(d, 1)) { if (new Date(d + 'T12:00:00').getDay()) n++; if (n > 200) fail('That leave is too long.'); }
      if (!n) fail('Those dates contain no working days.');
      if (val("SELECT 1 FROM leaves WHERE employee_id=? AND status<>'Rejected' AND from_date<=? AND to_date>=? AND id<>?", r.employee_id, r.to_date, r.from_date, old ? old.id : -1)) fail('There is already a leave request for these dates.');
      r.days = n; r.status = 'Pending';
    },
  },
  tasks: { after(id, r, old, u) { if (!old || old.assignee_id !== r.assignee_id) if (r.assignee_id !== u.employee_id) notify([employeeUser(r.assignee_id)], 'New task', r.title, '#/m/tasks/board'); } },
  committee_members: { before(r) { if (!r.employee_id === !r.student_id) fail('Choose either a staff member or a student.'); } },
  vouchers: { before(r) { positive(r.amount, 'Amount'); if (r.debit_id === r.credit_id) fail('Debit and credit must be different ledgers.'); r.voucher_no = next(`VCH-${year()}-`, 5); r.source = 'Manual'; } },
  items: { before(r, old) { if (!old) r.quantity = 0; } },
  stock_moves: {
    before(r) { positive(r.quantity, 'Quantity'); const i = row('items', r.item_id); if (r.kind !== 'Receipt' && i.quantity < r.quantity) fail(`Only ${i.quantity} ${i.unit || ''} of ${i.name} in stock.`); },
    after(id, r) { run('UPDATE items SET quantity=quantity+? WHERE id=?', r.kind === 'Receipt' ? r.quantity : -r.quantity, r.item_id); },
  },
  books: { before(r, old) { positive(r.copies, 'Copies'); const out = old ? countOf("SELECT count(*) FROM loans WHERE book_id=? AND status='Issued'", old.id) : 0; if (r.copies < out) fail(`${out} copies are on loan.`); r.available = r.copies - out; } },
  loans: {
    before(r) {
      const b = row('books', r.book_id), limit = Number(setting('loan_limit', 3));
      if (b.available < 1) fail('All copies of this book are on loan.');
      if (row('students', r.student_id).status !== 'Active') fail('This student is not active.');
      if (countOf("SELECT count(*) FROM loans WHERE student_id=? AND status='Issued'", r.student_id) >= limit) fail(`This student already has ${limit} books.`);
      Object.assign(r, { issued_on: today(), due_on: addDays(today(), Number(setting('loan_days', 14))), fine: 0, status: 'Issued' });
    },
    after(id, r) { run('UPDATE books SET available=available-1 WHERE id=?', r.book_id); },
  },
  hostel_allocations: {
    before(r) {
      const m = row('hostel_rooms', r.room_id, 'room');
      if (m.status !== 'Available') fail('This room is under maintenance.');
      if (val("SELECT 1 FROM hostel_allocations WHERE student_id=? AND status='Active'", r.student_id)) fail('This student already has a bed.');
      if (countOf("SELECT count(*) FROM hostel_allocations WHERE room_id=? AND status='Active'", m.id) >= m.beds) fail('This room is full.');
      const h = row('hostels', m.hostel_id), g = row('students', r.student_id).gender;
      if ((h.kind === 'Women' && g === 'Male') || (h.kind === 'Men' && g === 'Female')) fail(`${h.name} is a ${h.kind.toLowerCase()}'s hostel.`);
      r.status = 'Active';
    },
    remove(old) { if (old.status === 'Active') fail('Vacate the bed first.'); },
  },
  transport_allocations: { before(r, old) { if (old && old.route_id === r.route_id) return; const v = get('SELECT v.seats FROM routes r JOIN vehicles v ON v.id=r.vehicle_id WHERE r.id=?', r.route_id); if (!v) fail('Assign a vehicle to this route first.'); if (countOf('SELECT count(*) FROM transport_allocations WHERE route_id=?', r.route_id) >= v.seats) fail('Every seat on this route is taken.'); } },
  visitors: { before(r, old) { if (!old) { r.in_at = now(); r.badge_no ||= next('V-', 4); } }, after(id, r, old) { if (!old && r.meeting_id) notify([employeeUser(r.meeting_id)], 'Visitor at reception', `${r.name}: ${r.purpose}`); } },
  gate_passes: { before(r) { if (r.return_by < r.leave_on) fail('The return date cannot be before the leave date.'); r.status = 'Requested'; } },
  events: { before(r) { if (r.room_id && r.capacity) { const m = row('rooms', r.room_id); if (m.capacity && r.capacity > m.capacity) fail(`${m.name} holds ${m.capacity} people.`); } } },
  event_registrations: { before(r, old, u) { if (old) return; const e = row('events', r.event_id, 'event'); if (u.kind === 'student' && e.status !== 'Open for registration') fail('Registration is not open for this event.'); if (e.capacity && countOf('SELECT count(*) FROM event_registrations WHERE event_id=?', e.id) >= e.capacity) fail('This event is full.'); if (u.kind === 'student') r.attended = 0; } },
  users: {
    before(r, old, u) {
      if (u.role !== 'admin') fail('Only an administrator can change logins.', 403);
      if (old.id === u.id && (!r.active || r.role !== 'admin')) fail('You cannot remove your own administrator access.');
      if (old.student_id && r.role !== 'student') fail('A student login must keep the Student role.');
      if (!old.student_id && r.role === 'student') fail('Create student logins from the student record.');
    },
    after(id, r, old) { if (!r.active || r.role !== old.role) run('DELETE FROM sessions WHERE user_id=?', id); },
  },
};

/* ---------- Audience helper for notices ---------- */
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

async function kohaFetch(q) {
  const base = setting('koha_url').replace(/\/+$/, '');
  if (!base) fail('Koha is not connected. Add its address under Institute Setup → Settings.');
  let r;
  try {
    r = await fetch(`${base}/api/v1/biblios?_per_page=20&q=${encodeURIComponent(JSON.stringify({ title: { '-like': `%${q}%` } }))}`, { headers: { Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(setting('koha_user') + ':' + setting('koha_password')).toString('base64') }, signal: AbortSignal.timeout(10000), redirect: 'error' });
  } catch { fail('Koha did not respond. Check the address and that its REST API is switched on.', 502); }
  if (!r.ok) fail(`Koha refused the request (HTTP ${r.status}). Check the API user and its permissions.`, 502);
  const d = await r.json().catch(() => fail('Koha sent an unexpected reply.', 502));
  return (Array.isArray(d) ? d : []).map(b => ({ koha_id: b.biblio_id, title: b.title, author: b.author, isbn: b.isbn, publisher: b.publisher }));
}

const canSeeStudent = (u, sid) => { if (u.kind === 'student') { if (Number(sid) !== u.student_id) fail('Not allowed.', 403); } else need(u, 'students', 1); };

/* ---------- Actions ---------- */
const actions = {
  /* Admissions */
  'enquiry.convert'(b, u) {
    need(u, 'enquiries'); const e = row('enquiries', b.id);
    if (e.status === 'Converted') fail('Already converted.');
    if (!e.program_id || !e.email) fail('Add an email and a program to this enquiry first.');
    const no = next(`APP-${year()}-`);
    insert('applications', { app_no: no, name: e.name, email: e.email, phone: e.phone, program_id: e.program_id, status: 'Submitted', enquiry_id: e.id, created_by: u.id });
    update('enquiries', e.id, { status: 'Converted' });
    return { message: `Application ${no} created.` };
  },
  'application.move'(b, u) {
    need(u, 'admission'); const a = row('applications', b.id);
    if (!['Under review', 'Shortlisted', 'Offered', 'Rejected'].includes(b.stage)) fail('Choose a stage.');
    if (['Admitted', 'Rejected'].includes(a.status)) fail(`This application is already ${a.status.toLowerCase()}.`);
    update('applications', a.id, { status: b.stage, remarks: b.remarks || a.remarks });
    notify([a.user_id], 'Application update', `Your application is now: ${b.stage}`, '#/m/applicantportal/applicant');
    queue('Email', a.email, `Application ${a.app_no}`, `Dear ${a.name}, your application is now: ${b.stage}.`);
    return { message: `${a.name} moved to ${b.stage}.` };
  },
  'application.admit'(b, u) {
    need(u, 'admission'); const a = row('applications', b.id);
    if (a.status !== 'Offered') fail('Only applicants with an offer can be admitted.');
    const batch = row('batches', b.batch_id, 'batch');
    if (batch.program_id !== a.program_id) fail('Choose a batch of the program they applied for.');
    if (val('SELECT 1 FROM students WHERE email=? COLLATE NOCASE', a.email)) fail('A student with this email already exists.');
    const s = { name: a.name, email: a.email, phone: a.phone, batch_id: batch.id, dob: a.dob, gender: a.gender, category: a.category, guardian_name: a.guardian_name, address: a.address, status: 'Active', created_by: u.id };
    hooks.students.before(s, null, u);
    const sid = insert('students', s);
    if (a.document_id) insert('student_documents', { student_id: sid, title: 'Mark-sheet from application', kind: 'Mark-sheet', file_id: a.document_id, status: 'Pending' });
    update('applications', a.id, { status: 'Admitted' });
    const login = createUser({ username: s.roll_no, name: a.name, role: 'student', student_id: sid });
    if (a.user_id) { run('UPDATE users SET active=0 WHERE id=?', a.user_id); run('DELETE FROM sessions WHERE user_id=?', a.user_id); }
    const fs = get('SELECT * FROM fee_structures WHERE program_id=? AND semester=?', batch.program_id, batch.semester);
    if (fs) invoiceStudent(fs, sid, u);
    return { message: `${a.name} admitted as ${s.roll_no}.${fs ? ' First fee invoice created.' : ''}`, credentials: login };
  },
  'campaign.launch'(b, u) {
    need(u, 'campaigns'); const c = row('campaigns', b.id);
    if (!['Email', 'SMS'].includes(c.channel)) fail('Only email and SMS campaigns can be sent from here.');
    if (!c.message) fail('Write the campaign message first.');
    const list = all("SELECT DISTINCT email,phone FROM enquiries WHERE status IN ('New','Contacted','Interested')");
    let n = 0; for (const e of list) if (queue(c.channel, c.channel === 'Email' ? e.email : e.phone, c.name, c.message)) n++;
    update('campaigns', c.id, { status: 'Running', sent: (c.sent || 0) + n });
    return { message: `${n} messages added to the ${c.channel} queue.` };
  },
  'campaign.report'(b, u) {
    need(u, 'campaigns', 1); const c = row('campaigns', b.id);
    const r = get("SELECT count(*) leads, coalesce(sum(status='Converted'),0) won FROM enquiries WHERE campaign_id=?", c.id);
    return { title: c.name, facts: [['Leads', r.leads], ['Converted to applications', r.won], ['Conversion rate', r.leads ? Math.round(r.won / r.leads * 100) + '%' : '–'], ['Spent', '₹' + (c.spent || 0).toLocaleString('en-IN')], ['Cost per lead', r.leads ? '₹' + Math.round((c.spent || 0) / r.leads).toLocaleString('en-IN') : '–']] };
  },
  'pipeline'(b, u) { need(u, 'admission', 1); return all('SELECT a.id,a.app_no,a.name,a.status,a.last_score,p.code program FROM applications a LEFT JOIN programs p ON p.id=a.program_id ORDER BY a.id DESC LIMIT 400'); },

  /* Students, batches, logins */
  'student.login'(b, u) { need(u, 'users'); const s = row('students', b.id); if (studentUser(s.id)) fail('This student already has a login.'); return { message: 'Login created.', credentials: createUser({ username: s.roll_no, name: s.name, role: 'student', student_id: s.id }) }; },
  'employee.login'(b, u) {
    need(u, 'users'); if (u.role !== 'admin') fail('Only an administrator can create staff logins.', 403);
    if (['student', 'applicant'].includes(b.role)) fail('Choose a staff role.');
    const e = row('employees', b.id); if (employeeUser(e.id)) fail('This employee already has a login.');
    return { message: 'Login created.', credentials: createUser({ username: e.email, name: e.name, role: b.role, employee_id: e.id }) };
  },
  'user.reset'(b, u) { need(u, 'users'); if (u.role !== 'admin') fail('Only an administrator can reset passwords.', 403); const t = row('users', b.id); const pw = tempPassword(); setPassword(t.id, pw, true); return { message: 'Password reset.', credentials: { username: t.username, password: pw } }; },
  'batch.promote'(b, u) {
    need(u, 'programs'); const t = row('batches', b.id), p = row('programs', t.program_id);
    if (t.semester >= p.semesters) fail('This batch is already in its final semester.');
    update('batches', t.id, { semester: t.semester + 1 });
    return { message: `${t.name} is now in semester ${t.semester + 1}. Update its timetable.` };
  },
  'roles.get'(b, u) { need(u, 'users', 1); return { roles: ROLES, modules: MODULES.map(m => ({ id: m.id, name: m.name, group: m.group })), perms: all('SELECT * FROM role_perms') }; },
  'roles.set'(b, u) {
    if (u.role !== 'admin') fail('Only an administrator can change permissions.', 403);
    if (!ROLES[b.role] || ['admin', 'student', 'applicant'].includes(b.role)) fail('This role has fixed permissions.');
    if (!MODULES.some(m => m.id === b.module) || ![0, 1, 2].includes(b.level)) fail('Unknown permission.');
    run('INSERT INTO role_perms VALUES(?,?,?) ON CONFLICT(role,module) DO UPDATE SET level=excluded.level', b.role, b.module, b.level);
    return { message: 'Permission saved.' };
  },
  'settings.get'(b, u) { need(u, 'setup'); return Object.fromEntries(SETTINGS.map(k => [k, SECRET.has(k) ? (setting(k) ? '••••••••' : '') : setting(k)])); },
  'settings.set'(b, u) {
    need(u, 'setup'); if (u.role !== 'admin') fail('Only an administrator can change settings.', 403);
    for (const k of ['koha_url', 'gateway_url']) if (b[k] && !/^https?:\/\/[^\s]+$/.test(b[k])) fail('Addresses must start with http:// or https://');
    for (const k of ['attendance_min', 'loan_days', 'loan_limit', 'fine_per_day', 'co_target']) if (k in b && !(Number(b[k]) >= 0)) fail('Limits must be numbers of zero or more.');
    for (const k of SETTINGS) if (k in b && !(SECRET.has(k) && /^•+$/.test(b[k]))) setSetting(k, String(b[k]).slice(0, 500));
    return { message: 'Settings saved.' };
  },

  /* Attendance */
  'attendance.sheet'(b, u) {
    need(u, 'attendance'); ownCourse(u, b.course_id); if (!isDate(b.date)) fail('Choose a date.');
    const have = Object.fromEntries(all('SELECT student_id,status FROM attendance WHERE course_id=? AND date=?', b.course_id, b.date).map(r => [r.student_id, r.status]));
    return { saved: Object.keys(have).length > 0, rows: roster(b.course_id).map(s => ({ ...s, status: have[s.id] || 'Present' })) };
  },
  'attendance.save'(b, u) {
    need(u, 'attendance'); ownCourse(u, b.course_id);
    if (!isDate(b.date) || b.date > today()) fail('Attendance cannot be marked for a future date.');
    const ok = new Set(roster(b.course_id).map(s => s.id)); let n = 0;
    for (const r of b.rows || []) {
      if (!ok.has(r.id) || !['Present', 'Absent', 'Late', 'Excused'].includes(r.status)) fail('The class list has changed. Reload the sheet.');
      run('INSERT INTO attendance(date,course_id,student_id,status,created_by) VALUES(?,?,?,?,?) ON CONFLICT(course_id,student_id,date) DO UPDATE SET status=excluded.status', b.date, b.course_id, r.id, r.status, u.id); n++;
    }
    return { message: `Attendance saved for ${n} students.` };
  },
  'attendance.summary'(b, u) {
    need(u, 'attendance', 1);
    const min = Number(setting('attendance_min', 75));
    const rows = all(`SELECT s.id,s.roll_no,s.name,b.name batch, count(*) classes, sum(a.status IN ('Present','Late')) attended FROM attendance a JOIN students s ON s.id=a.student_id JOIN batches b ON b.id=s.batch_id
      WHERE a.status<>'Excused' AND s.status='Active' ${b.course_id ? 'AND a.course_id=' + (Number(b.course_id) || -1) : ''} GROUP BY s.id ORDER BY attended*1.0/classes`);
    return { min, rows: rows.map(r => ({ ...r, pct: Math.round(r.attended / r.classes * 1000) / 10 })) };
  },

  /* Assignments & exams */
  'submission.grade'(b, u) {
    need(u, 'assignments'); const s = row('submissions', b.id), a = row('assignments', s.assignment_id); ownCourse(u, a.course_id);
    const m = Number(b.marks); if (!(m >= 0 && m <= a.max_marks)) fail(`Marks must be between 0 and ${a.max_marks}.`);
    update('submissions', s.id, { marks: m, feedback: b.feedback, status: 'Graded' });
    notify([studentUser(s.student_id)], 'Assignment graded', `${a.title}: ${m}/${a.max_marks}`, '#/m/assignments/submissions');
    return { message: 'Grade saved.' };
  },
  'exam.sheet'(b, u) {
    need(u, 'exams'); const x = row('exams', b.exam_id, 'exam'); ownCourse(u, x.course_id);
    const have = Object.fromEntries(all('SELECT m.student_id,m.marks,m.absent FROM marks m WHERE exam_id=?', x.id).map(r => [r.student_id, r]));
    return { exam: x, rows: roster(x.course_id).map(s => ({ ...s, marks: have[s.id] ? have[s.id].marks : null, absent: have[s.id] ? have[s.id].absent : 0 })) };
  },
  'exam.save'(b, u) {
    need(u, 'exams'); const x = row('exams', b.exam_id, 'exam'); ownCourse(u, x.course_id);
    if (x.published) fail('This result is already published.');
    const ok = new Map(roster(x.course_id).map(s => [s.id, s.name])); let n = 0;
    for (const r of b.rows || []) {
      if (!ok.has(r.id)) fail('The class list has changed. Reload the sheet.');
      if (!r.absent && (r.marks === null || r.marks === '')) { run('DELETE FROM marks WHERE exam_id=? AND student_id=?', x.id, r.id); continue; }
      const m = r.absent ? 0 : Number(r.marks);
      if (!(m >= 0 && m <= x.max_marks)) fail(`${ok.get(r.id)}: marks must be between 0 and ${x.max_marks}.`);
      run('INSERT INTO marks(exam_id,student_id,marks,absent,created_by) VALUES(?,?,?,?,?) ON CONFLICT(exam_id,student_id) DO UPDATE SET marks=excluded.marks,absent=excluded.absent', x.id, r.id, m, r.absent ? 1 : 0, u.id); n++;
    }
    return { message: `Marks saved for ${n} students.` };
  },
  'exam.publish'(b, u) {
    need(u, 'exams'); const x = row('exams', b.id, 'exam'); ownCourse(u, x.course_id);
    if (x.published) fail('Already published.');
    const list = roster(x.course_id), missing = list.filter(s => !val('SELECT 1 FROM marks WHERE exam_id=? AND student_id=?', x.id, s.id)).length;
    if (!list.length) fail('No students take this course at the moment.');
    if (missing) fail(`${missing} students have no marks yet. Enter marks or mark them absent.`);
    update('exams', x.id, { published: 1 });
    notify(list.map(s => studentUser(s.id)), 'Result published', x.name, '#/m/exams/marksheet');
    return { message: 'Result published.' };
  },
  'results'(b, u) { const sid = u.kind === 'student' ? u.student_id : Number(b.student_id); if (u.kind !== 'student') need(u, 'exams', 1); const s = row('students', sid, 'student'); return { student: { id: s.id, name: s.name, roll_no: s.roll_no }, ...results(sid) }; },
  'completion.check'(b, u) { need(u, 'completion', 1); return clearance(b.student_id); },
  'completion.complete'(b, u) {
    need(u, 'completion'); const c = clearance(b.student_id);
    if (c.done) fail('This student has already completed.');
    if (!c.ready) fail('Every clearance item must be complete first.');
    insert('completions', { student_id: c.student.id, completed_on: today(), cgpa: c.cgpa, credits: c.credits, remarks: b.remarks, created_by: u.id });
    const s = row('students', c.student.id), p = val('SELECT program_id FROM batches WHERE id=?', s.batch_id);
    update('students', s.id, { status: 'Graduated' });
    insert('alumni', { name: s.name, student_id: s.id, email: s.email, phone: s.phone, program_id: p, graduation_year: Number(year()) });
    return { message: `${s.name} has graduated and was added to the alumni list.` };
  },
  'obe.attainment'(b, u) {
    need(u, 'obe', 1); const c = row('courses', b.course_id, 'course'), target = Number(setting('co_target', 60));
    const cos = all("SELECT * FROM outcomes WHERE kind='CO' AND course_id=? ORDER BY code", c.id).map(o => {
      const r = get(`SELECT count(*) n, coalesce(sum(m.marks/x.max_marks*100>=?),0) hit FROM marks m JOIN exams x ON x.id=m.exam_id JOIN exam_outcomes l ON l.exam_id=x.id WHERE l.co_id=? AND x.published=1`, target, o.id);
      const pct = r.n ? r.hit / r.n * 100 : null;
      return { id: o.id, code: o.code, statement: o.statement, pct: pct === null ? null : Math.round(pct), level: pct === null ? null : pct >= 70 ? 3 : pct >= 60 ? 2 : pct >= 50 ? 1 : 0 };
    });
    const map = all("SELECT m.*,o.code po,o.statement FROM outcome_map m JOIN outcomes o ON o.id=m.po_id WHERE m.co_id IN (SELECT id FROM outcomes WHERE course_id=?) ORDER BY o.code", c.id);
    const pos = {};
    for (const m of map) { const co = cos.find(x => x.id === m.co_id), p = pos[m.po_id] ||= { code: m.po, statement: m.statement, links: {}, num: 0, den: 0 }; p.links[co.code] = Number(m.strength); if (co.level !== null) { p.num += co.level * m.strength; p.den += Number(m.strength); } }
    return { target, cos, pos: Object.values(pos).map(p => ({ code: p.code, statement: p.statement, links: p.links, value: p.den ? Math.round(p.num / p.den * 100) / 100 : null })) };
  },

  /* Certificates & documents */
  'certificate.issue'(b, u) {
    need(u, 'certificates'); const c = row('certificates', b.id); if (c.status !== 'Requested') fail('This request has already been handled.');
    if (['Provisional degree', 'Course completion'].includes(c.kind) && !val('SELECT 1 FROM completions WHERE student_id=?', c.student_id)) fail('Complete this student under Completion Management first.');
    if (['Transfer', 'Fee paid'].includes(c.kind) && countOf('SELECT count(*) FROM invoices WHERE student_id=? AND balance>0', c.student_id)) fail('This student still has unpaid fees.');
    const serial = next(`CERT-${year()}-`); update('certificates', c.id, { status: 'Issued', serial, issued_on: today(), verify_code: crypto.randomBytes(6).toString('hex').toUpperCase() });
    notify([studentUser(c.student_id)], 'Certificate ready', `${c.kind} certificate ${serial}`, '#/m/certificates/certificates');
    return { message: `${serial} issued.`, print: `/print/certificate/${c.id}` };
  },
  'certificate.reject'(b, u) { need(u, 'certificates'); const c = row('certificates', b.id); if (c.status !== 'Requested') fail('This request has already been handled.'); update('certificates', c.id, { status: 'Rejected' }); notify([studentUser(c.student_id)], 'Certificate request rejected', c.kind); return { message: 'Request rejected.' }; },
  'document.verify'(b, u) { need(u, 'certificates'); if (!['Verified', 'Rejected'].includes(b.result)) fail('Choose a result.'); update('student_documents', row('student_documents', b.id).id, { status: b.result }); return { message: `Document ${b.result.toLowerCase()}.` }; },

  /* Fees */
  'fees.generate'(b, u) {
    need(u, 'fees'); const fs = row('fee_structures', b.id); positive(fs.total, 'The fee total');
    const list = all("SELECT s.id FROM students s JOIN batches b ON b.id=s.batch_id WHERE b.program_id=? AND b.semester=? AND s.status='Active'", fs.program_id, fs.semester);
    const n = list.filter(s => invoiceStudent(fs, s.id, u)).length;
    return { message: n ? `${n} invoices created.` : 'Every student already has this invoice.' };
  },
  'fees.pay'(b, u) {
    need(u, 'fees'); const i = row('invoices', b.id, 'invoice'), amount = money(positive(b.amount, 'Amount'));
    if (amount > i.balance) fail(`The balance is only ₹${i.balance.toLocaleString('en-IN')}.`);
    if (!['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'].includes(b.mode)) fail('Choose how it was paid.');
    if (b.mode !== 'Cash' && !b.reference) fail('Enter the transaction or cheque reference.');
    const no = next(`RCP-${year()}-`, 5);
    const id = insert('payments', { receipt_no: no, invoice_id: i.id, student_id: i.student_id, paid_on: today(), amount, mode: b.mode, reference: b.reference, reversed: 0, created_by: u.id });
    post(today(), 'Receipt', b.mode === 'Cash' ? 'Cash' : 'Bank', 'Fees receivable', amount, `Receipt ${no} against ${i.invoice_no}`, no, u);
    refreshInvoice(i.id); notify([studentUser(i.student_id)], 'Payment received', `${no}: ₹${amount.toLocaleString('en-IN')}`, '#/m/fees/payments');
    return { message: `Receipt ${no} created.`, print: `/print/receipt/${id}` };
  },
  'fees.reverse'(b, u) {
    need(u, 'fees'); const p = row('payments', b.id, 'receipt'); if (p.reversed) fail('Already reversed.'); if (!b.reason) fail('Give a reason.');
    update('payments', p.id, { reversed: 1 });
    post(today(), 'Journal', 'Fees receivable', p.mode === 'Cash' ? 'Cash' : 'Bank', p.amount, `Reversal of ${p.receipt_no}: ${b.reason}`, p.receipt_no, u);
    refreshInvoice(p.invoice_id); return { message: `${p.receipt_no} reversed.` };
  },
  'award.approve'(b, u) {
    need(u, 'scholarship'); const a = row('awards', b.id), s = row('schemes', a.scheme_id); if (a.status !== 'Applied') fail('Already decided.');
    if (s.seats && countOf("SELECT count(*) FROM awards WHERE scheme_id=? AND status='Approved'", s.id) >= s.seats) fail(`All ${s.seats} awards in this scheme are used.`);
    const i = get('SELECT * FROM invoices WHERE student_id=? AND balance>0 ORDER BY due_on,id', a.student_id); if (!i) fail('This student has no unpaid invoice to credit.');
    const amt = money(Math.min(a.amount, i.balance));
    update('invoices', i.id, { discount: money(i.discount + amt) }); refreshInvoice(i.id);
    update('awards', a.id, { status: 'Approved', amount: amt, invoice_id: i.id });
    post(today(), 'Journal', 'Scholarships', 'Fees receivable', amt, `${s.name} credited to ${i.invoice_no}`, `AWARD-${a.id}`, u);
    notify([studentUser(a.student_id)], 'Scholarship approved', `${s.name}: ₹${amt.toLocaleString('en-IN')}`, '#/m/scholarship/awards');
    return { message: `₹${amt.toLocaleString('en-IN')} credited to ${i.invoice_no}.` };
  },
  'award.reject'(b, u) { need(u, 'scholarship'); const a = row('awards', b.id); if (a.status !== 'Applied') fail('Already decided.'); update('awards', a.id, { status: 'Rejected' }); notify([studentUser(a.student_id)], 'Scholarship application', 'Your application was not approved.'); return { message: 'Application rejected.' }; },
  'trial'(b, u) {
    need(u, 'accounting', 1);
    const rows = all(`SELECT l.name,l.kind, coalesce((SELECT sum(amount) FROM vouchers WHERE debit_id=l.id),0) dr, coalesce((SELECT sum(amount) FROM vouchers WHERE credit_id=l.id),0) cr FROM ledgers l ORDER BY l.kind,l.name`)
      .map(r => { const n = money(r.dr - r.cr); return { name: r.name, kind: r.kind, debit: n > 0 ? n : 0, credit: n < 0 ? -n : 0 }; });
    return { rows, debit: money(rows.reduce((a, r) => a + r.debit, 0)), credit: money(rows.reduce((a, r) => a + r.credit, 0)) };
  },

  /* HR */
  'leave.decide'(b, u) { need(u, 'hr'); const l = row('leaves', b.id); if (l.status !== 'Pending') fail('Already decided.'); if (l.employee_id === u.employee_id && u.role !== 'admin') fail('Someone else must decide your own leave.'); if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.'); update('leaves', l.id, { status: b.decision }); notify([employeeUser(l.employee_id)], `Leave ${b.decision.toLowerCase()}`, `${l.from_date} to ${l.to_date}`, '#/m/hr/leaves'); return { message: `Leave ${b.decision.toLowerCase()}.` }; },
  'payroll.run'(b, u) {
    need(u, 'hr'); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month || '')) fail('Choose a month.'); if (b.month > today().slice(0, 7)) fail('Payroll cannot be run for a future month.');
    let n = 0, total = 0;
    const last = new Date(Number(b.month.slice(0, 4)), Number(b.month.slice(5)), 0).getDate();
    for (const e of all("SELECT * FROM employees WHERE status<>'Left' AND basic_pay>0 AND (joined_on IS NULL OR joined_on<=?)", `${b.month}-${last}`)) {
      if (val('SELECT 1 FROM payslips WHERE employee_id=? AND month=?', e.id, b.month)) continue;
      let unpaid = 0; // unpaid working days falling inside this month
      for (const l of all("SELECT * FROM leaves WHERE employee_id=? AND kind='Unpaid' AND status='Approved' AND from_date<=? AND to_date>=?", e.id, `${b.month}-${last}`, `${b.month}-01`))
        for (let d = l.from_date; d <= l.to_date; d = addDays(d, 1)) if (d.startsWith(b.month) && new Date(d + 'T12:00:00').getDay()) unpaid++;
      const gross = (e.basic_pay || 0) + (e.allowances || 0), net = money(Math.max(0, gross - (e.deductions || 0) - gross / 30 * unpaid));
      insert('payslips', { month: b.month, employee_id: e.id, basic: e.basic_pay, allowances: e.allowances || 0, deductions: money((e.deductions || 0) + gross / 30 * unpaid), unpaid_days: unpaid, net, status: 'Generated', created_by: u.id });
      n++; total += net;
    }
    if (n) post(today(), 'Journal', 'Salaries', 'Salaries payable', total, `Payroll ${b.month} (net)`, `PAYROLL-${b.month}`, u);
    return { message: n ? `${n} payslips created, ₹${money(total).toLocaleString('en-IN')} net.` : 'Payslips already exist for everyone this month.' };
  },
  'payslip.pay'(b, u) { need(u, 'hr'); const p = row('payslips', b.id); if (p.status === 'Paid') fail('Already paid.'); update('payslips', p.id, { status: 'Paid', paid_on: today() }); post(today(), 'Payment', 'Salaries payable', 'Bank', p.net, `Salary ${p.month}`, `PAYSLIP-${p.id}`, u); return { message: 'Marked as paid.' }; },

  /* Campus */
  'library.return'(b, u) {
    need(u, 'library'); const l = row('loans', b.id); if (l.status !== 'Issued') fail('Already returned.');
    const late = Math.max(0, Math.round((new Date(today()) - new Date(l.due_on)) / 864e5)), fine = money(late * Number(setting('fine_per_day', 2)));
    update('loans', l.id, { status: 'Returned', returned_on: today(), fine }); run('UPDATE books SET available=available+1 WHERE id=?', l.book_id);
    return { message: fine ? `Returned ${late} days late. Fine: ₹${fine}.` : 'Book returned on time.' };
  },
  'library.renew'(b, u) { need(u, 'library'); const l = row('loans', b.id); if (l.status !== 'Issued') fail('Already returned.'); if (l.due_on < today()) fail('This book is overdue. Return it first.'); const d = addDays(today(), Number(setting('loan_days', 14))); update('loans', l.id, { due_on: d }); return { message: `Renewed until ${d}.` }; },
  async 'koha.search'(b, u) { need(u, 'library', 1); if (!String(b.q || '').trim()) fail('Type a title to search for.'); return kohaFetch(String(b.q).slice(0, 100)); },
  'koha.import'(b, u) { need(u, 'library'); if (!b.koha_id || !b.title) fail('Nothing to import.'); if (val('SELECT 1 FROM books WHERE koha_id=?', b.koha_id)) fail('This title is already in the catalogue.'); insert('books', { accession_no: 'KOHA-' + Number(b.koha_id), title: String(b.title), author: b.author, isbn: b.isbn, publisher: b.publisher, copies: 1, available: 1, koha_id: Number(b.koha_id) }); return { message: 'Added to the catalogue.' }; },
  'hostel.vacate'(b, u) { need(u, 'hostel'); const a = row('hostel_allocations', b.id); if (a.status !== 'Active') fail('Already vacated.'); update('hostel_allocations', a.id, { status: 'Vacated', to_date: today() }); return { message: 'Bed vacated.' }; },
  'hostel.occupancy'(b, u) { need(u, 'hostel', 1); return all("SELECT h.name hostel,r.id,r.number,r.beds,r.status,(SELECT count(*) FROM hostel_allocations a WHERE a.room_id=r.id AND a.status='Active') used FROM hostel_rooms r JOIN hostels h ON h.id=r.hostel_id ORDER BY h.name,r.number"); },
  'visitor.out'(b, u) { need(u, 'frontdesk'); const v = row('visitors', b.id); if (v.out_at) fail('Already checked out.'); update('visitors', v.id, { out_at: now() }); return { message: `${v.name} checked out.` }; },
  'gate.decide'(b, u) { need(u, 'gate'); const g = row('gate_passes', b.id); if (g.status !== 'Requested') fail('Already decided.'); if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.'); update('gate_passes', g.id, { status: b.decision }); notify([studentUser(g.student_id)], `Gate pass ${b.decision.toLowerCase()}`, g.reason, '#/m/gate/gate_passes'); return { message: `Pass ${b.decision.toLowerCase()}.` }; },
  'gate.out'(b, u) { need(u, 'gate'); const g = row('gate_passes', b.id); if (g.status !== 'Approved') fail('This pass is not approved.'); update('gate_passes', g.id, { status: 'Out', out_at: now() }); return { message: 'Student marked out.' }; },
  'gate.in'(b, u) { need(u, 'gate'); const g = row('gate_passes', b.id); if (g.status !== 'Out') fail('This student is not out.'); update('gate_passes', g.id, { status: 'Returned', in_at: now() }); return { message: today() > g.return_by ? 'Student marked in. They returned late.' : 'Student marked in.' }; },

  /* Elections: only a running total and a separate "has voted" list are stored, so a vote cannot be traced to a person */
  'election.open'(b, u) { need(u, 'elections'); const e = row('elections', b.id); if (e.status !== 'Draft') fail('Voting has already been opened.'); if (countOf('SELECT count(*) FROM candidates WHERE election_id=?', e.id) < 2) fail('Add at least two candidates.'); update('elections', e.id, { status: 'Open' }); notify(audience('Students').map(x => x.id), 'Voting is open', e.title, '#/m/elections/ballot'); return { message: 'Voting is open.' }; },
  'election.close'(b, u) { need(u, 'elections'); const e = row('elections', b.id); if (e.status !== 'Open') fail('Voting is not open.'); update('elections', e.id, { status: 'Closed' }); return { message: 'Voting closed. The result is now visible.' }; },
  'election.list'(b, u) {
    if (u.kind !== 'student') need(u, 'elections', 1);
    return all("SELECT id,title,position,voting_on,description,status,turnout FROM elections WHERE status<>'Draft' ORDER BY id DESC").map(e => ({
      ...e, voted: u.student_id ? !!val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id) : null,
      candidates: all('SELECT c.id,c.symbol,c.manifesto,c.votes,s.name,b.name batch FROM candidates c JOIN students s ON s.id=c.student_id JOIN batches b ON b.id=s.batch_id WHERE c.election_id=? ORDER BY s.name', e.id).map(c => { if (e.status !== 'Closed') delete c.votes; return c; }),
    }));
  },
  'election.vote'(b, u) {
    if (u.kind !== 'student') fail('Only students can vote.', 403);
    const e = row('elections', b.election_id); if (e.status !== 'Open') fail('Voting is not open.');
    if (val('SELECT status FROM students WHERE id=?', u.student_id) !== 'Active') fail('Only active students can vote.');
    if (!val('SELECT 1 FROM candidates WHERE id=? AND election_id=?', b.candidate_id, e.id)) fail('Choose a candidate.');
    if (val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id)) fail('You have already voted.');
    run('INSERT INTO election_voters VALUES(?,?)', e.id, u.student_id);
    run('UPDATE candidates SET votes=votes+1 WHERE id=?', b.candidate_id); run('UPDATE elections SET turnout=turnout+1 WHERE id=?', e.id);
    return { message: 'Your vote has been counted.', noAudit: true };
  },

  /* Surveys */
  'survey.open'(b, u) {
    if (u.kind === 'applicant') return [];
    const aud = u.kind === 'student' ? 'Students' : 'Staff';
    return all("SELECT id,title,intro,anonymous,closes_on FROM surveys s WHERE status='Open' AND audience IN ('Everyone',?) AND (closes_on IS NULL OR closes_on>=?) AND NOT EXISTS(SELECT 1 FROM survey_respondents r WHERE r.survey_id=s.id AND r.user_id=?)", aud, today(), u.id)
      .map(s => ({ ...s, questions: all('SELECT id,question,kind FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id) }));
  },
  'survey.submit'(b, u) {
    const s = actions['survey.open']({}, u).find(x => x.id === Number(b.survey_id)) || fail('This survey is closed, or you have already responded.');
    run('INSERT INTO survey_respondents VALUES(?,?)', s.id, u.id);
    for (const q of s.questions) {
      const v = String((b.answers || {})[q.id] ?? '').trim().slice(0, 2000);
      if (q.kind !== 'Text' && !v) fail('Please answer every question.');
      if (q.kind === 'Rating 1-5' && !/^[1-5]$/.test(v)) fail('Ratings go from 1 to 5.');
      if (q.kind === 'Yes / No' && !['Yes', 'No'].includes(v)) fail('Answer yes or no.');
      if (v) run('INSERT INTO survey_answers VALUES(?,?,?,?,?)', crypto.randomUUID(), s.id, q.id, s.anonymous ? null : u.id, v);
    }
    return { message: 'Thank you. Your response is recorded.', noAudit: true };
  },
  'survey.results'(b, u) {
    need(u, 'survey', 1); const s = row('surveys', b.survey_id, 'survey'), n = countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', s.id);
    if (s.anonymous && n && n < 5) return { survey: s.title, n, hidden: true, questions: [] };
    return { survey: s.title, n, questions: all('SELECT * FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id).map(q => ({
      question: q.question, kind: q.kind,
      counts: q.kind === 'Text' ? null : (q.kind === 'Yes / No' ? ['Yes', 'No'] : ['1', '2', '3', '4', '5']).map(v => ({ label: v, value: countOf('SELECT count(*) FROM survey_answers WHERE question_id=? AND value=?', q.id, v) })),
      texts: q.kind === 'Text' ? all('SELECT value FROM survey_answers WHERE question_id=? ORDER BY id LIMIT 200', q.id).map(r => r.value) : null })) };
  },

  /* Messaging */
  'message.send'(b, u) {
    need(u, 'messaging'); if (!b.title || !b.body) fail('Write a title and a message.'); if (!['App', 'Email', 'SMS'].includes(b.channel)) fail('Choose a channel.');
    const ids = audience(b.audience).map(r => r.id); if (!ids.length) fail('Nobody matches this audience.');
    notify(ids, b.title, b.body);
    let q = 0; if (b.channel !== 'App') for (const id of ids) { const c = contact(id); if (queue(b.channel, b.channel === 'Email' ? c.email : c.phone, b.title, b.body)) q++; }
    insert('messages', { title: b.title, body: b.body, audience: b.audience_label || b.audience, channel: b.channel, recipients: ids.length, sent_by: u.username, created_by: u.id });
    return { message: `Notice sent to ${ids.length} people in the app.${q ? ` ${q} ${b.channel} messages queued.` : ''}` };
  },
  async 'outbox.flush'(b, u) {
    need(u, 'messaging'); const url = setting('gateway_url'); if (!url) fail('No email/SMS gateway is connected. Add one under Institute Setup → Settings.');
    let ok = 0, bad = 0;
    for (const m of all("SELECT * FROM outbox WHERE status='Queued' ORDER BY id LIMIT 50")) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + setting('gateway_token') }, body: JSON.stringify({ channel: m.channel, to: m.recipient, subject: m.subject, body: m.body }), signal: AbortSignal.timeout(8000), redirect: 'error' });
        if (!r.ok) throw new Error('HTTP ' + r.status); update('outbox', m.id, { status: 'Sent' }); ok++;
      } catch (e) { update('outbox', m.id, { status: 'Failed', error: String(e.message).slice(0, 200) }); bad++; }
    }
    return { message: `${ok} sent, ${bad} failed.` };
  },
  'inbox'(b, u) { return all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id); },
  'inbox.read'(b, u) { run('UPDATE notifications SET seen=1 WHERE user_id=?', u.id); return { noAudit: true }; },

  /* Portals */
  'portal.student'(b, u) {
    const sid = u.kind === 'student' ? u.student_id : Number(b.student_id); canSeeStudent(u, sid);
    const s = get('SELECT s.id,s.name,s.roll_no,s.batch_id,b.name batch,b.semester,p.name program FROM students s JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE s.id=?', sid) || fail('Choose a student.');
    const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()], r = results(sid);
    const mine = u.kind === 'student', may = m => mine || level(u, m) > 0;
    return {
      student: s, day, cgpa: may('exams') ? r.cgpa : null, attendance: attendancePct(sid), min: Number(setting('attendance_min', 75)),
      due: may('fees') ? money(val('SELECT coalesce(sum(balance),0) FROM invoices WHERE student_id=? AND balance>0', sid)) : null,
      loans: all("SELECT b.title,l.due_on FROM loans l JOIN books b ON b.id=l.book_id WHERE l.student_id=? AND l.status='Issued'", sid),
      classes: all('SELECT t.start_time,t.end_time,c.name course,r.name room,e.name faculty FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN employees e ON e.id=t.faculty_id WHERE t.batch_id=? AND t.day=? ORDER BY t.start_time', s.batch_id, day),
      assignments: all(`SELECT a.id,a.title,a.due_on,c.code FROM assignments a JOIN courses c ON c.id=a.course_id JOIN batches b ON b.program_id=c.program_id AND b.semester=c.semester WHERE b.id=? AND a.due_on>=? AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.assignment_id=a.id AND x.student_id=?) ORDER BY a.due_on LIMIT 6`, s.batch_id, addDays(today(), -7), sid),
      upcoming: all("SELECT title,starts_on,kind FROM calendar_entries WHERE audience<>'Staff' AND starts_on>=? ORDER BY starts_on LIMIT 5", today()),
      votes: mine ? countOf("SELECT count(*) FROM elections e WHERE status='Open' AND NOT EXISTS(SELECT 1 FROM election_voters v WHERE v.election_id=e.id AND v.student_id=?)", sid) : 0,
      surveys: mine ? actions['survey.open']({}, u).length : 0,
    };
  },
  'portal.faculty'(b, u) {
    if (u.kind !== 'employee') fail('Not allowed.', 403);
    let eid = u.employee_id; if (b.employee_id && Number(b.employee_id) !== eid) { need(u, 'facultyportal', 1); eid = Number(b.employee_id); }
    const e = get('SELECT id,name,designation FROM employees WHERE id=?', eid) || fail('Choose a staff member.');
    const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
    return {
      employee: e, day,
      classes: all('SELECT t.start_time,t.end_time,t.course_id,c.name course,r.name room,b.name batch,(SELECT count(*) FROM attendance a WHERE a.course_id=t.course_id AND a.date=?) marked FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN batches b ON b.id=t.batch_id WHERE t.faculty_id=? AND t.day=? ORDER BY t.start_time', today(), eid, day),
      courses: all('SELECT c.id,c.code,c.name,c.semester,(SELECT count(*) FROM students s JOIN batches b ON b.id=s.batch_id WHERE b.program_id=c.program_id AND b.semester=c.semester AND s.status=\'Active\') students FROM courses c WHERE c.faculty_id=? ORDER BY c.code', eid),
      grading: all("SELECT a.title,count(*) n FROM submissions s JOIN assignments a ON a.id=s.assignment_id JOIN courses c ON c.id=a.course_id WHERE c.faculty_id=? AND s.status<>'Graded' GROUP BY a.id", eid),
      exams: all('SELECT x.id,x.name,x.held_on FROM exams x JOIN courses c ON c.id=x.course_id WHERE c.faculty_id=? AND x.published=0 ORDER BY x.held_on', eid),
      tasks: all("SELECT id,title,due_on,priority,status FROM tasks WHERE assignee_id=? AND status<>'Done' ORDER BY due_on LIMIT 8", eid),
    };
  },
  'portal.applicant'(b, u) {
    if (u.kind === 'applicant') return get('SELECT a.id,a.app_no,a.name,a.status,p.name program FROM applications a LEFT JOIN programs p ON p.id=a.program_id WHERE a.user_id=?', u.id) || fail('No application found.');
    need(u, 'admission', 1); return { staff: true, open: setting('admissions_open') === '1', counts: all('SELECT status label,count(*) value FROM applications WHERE user_id IS NOT NULL GROUP BY status') };
  },
  'timetable.grid'(b, u) {
    let w, p;
    if (u.kind === 'student') { w = 't.batch_id=?'; p = u.batch_id; }
    else if (b.batch_id && level(u, 'timetable')) { w = 't.batch_id=?'; p = b.batch_id; }
    else { w = 't.faculty_id=?'; p = u.employee_id; }
    return all(`SELECT t.day,t.start_time,t.end_time,c.code,c.name course,r.name room,e.name faculty,b.name batch FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN employees e ON e.id=t.faculty_id JOIN batches b ON b.id=t.batch_id WHERE ${w} ORDER BY t.start_time`, p);
  },
  'calendar.month'(b, u) {
    if (!/^\d{4}-\d{2}$/.test(b.month || '')) fail('Choose a month.');
    const a = access(u, ENTITIES.calendar_entries); if (!a.where) fail('Not allowed.', 403);
    return all(`SELECT t.id,t.title,t.kind,t.starts_on,coalesce(t.ends_on,t.starts_on) ends_on FROM calendar_entries t WHERE ${a.where} AND t.starts_on<=? AND coalesce(t.ends_on,t.starts_on)>=? ORDER BY t.starts_on`, b.month + '-31', b.month + '-01');
  },

  /* Dashboard & analytics: each figure appears only if the viewer may open that module */
  'dashboard'(b, u) {
    if (u.kind !== 'employee') fail('Not allowed.', 403);
    const may = m => level(u, m) > 0, k = [], add = (m, label, value, link, unit) => may(m) && k.push({ label, value, link, unit });
    add('students', 'Active students', countOf("SELECT count(*) FROM students WHERE status='Active'"), '#/m/students/students');
    add('fees', 'Fees outstanding', money(val('SELECT coalesce(sum(balance),0) FROM invoices WHERE balance>0')), '#/m/fees/invoices', '₹');
    add('admission', 'Applications in progress', countOf("SELECT count(*) FROM applications WHERE status NOT IN ('Admitted','Rejected')"), '#/m/admission/pipeline');
    add('employees', 'Staff', countOf("SELECT count(*) FROM employees WHERE status<>'Left'"), '#/m/employees/employees');
    add('library', 'Books on loan', countOf("SELECT count(*) FROM loans WHERE status='Issued'"), '#/m/library/loans');
    add('hostel', 'Hostel beds in use', countOf("SELECT count(*) FROM hostel_allocations WHERE status='Active'"), '#/m/hostel/occupancy');
    const q = [], todo = (m, label, sql, link, ...p) => { if (level(u, m) < 1) return; const n = countOf(sql, ...p); if (n) q.push({ label, n, link }); };
    todo('hr', 'Leave requests to decide', "SELECT count(*) FROM leaves WHERE status='Pending'", '#/m/hr/leaves?status=Pending');
    todo('certificates', 'Certificate requests', "SELECT count(*) FROM certificates WHERE status='Requested'", '#/m/certificates/certificates?status=Requested');
    todo('grievance', 'Open grievances', "SELECT count(*) FROM grievances WHERE status='Open'", '#/m/grievance/grievances?status=Open');
    todo('gate', 'Gate passes to decide', "SELECT count(*) FROM gate_passes WHERE status='Requested'", '#/m/gate/gate_passes?status=Requested');
    todo('scholarship', 'Scholarship applications', "SELECT count(*) FROM awards WHERE status='Applied'", '#/m/scholarship/awards?status=Applied');
    todo('enquiries', 'Enquiry follow-ups due', "SELECT count(*) FROM enquiries WHERE status IN ('New','Contacted','Interested') AND follow_up_on<=?", '#/m/enquiries/enquiries', today());
    todo('fees', 'Overdue invoices', 'SELECT count(*) FROM invoices WHERE balance>0 AND due_on<?', '#/m/fees/invoices', today());
    todo('library', 'Overdue books', "SELECT count(*) FROM loans WHERE status='Issued' AND due_on<?", '#/m/library/loans?status=Issued', today());
    todo('inventory', 'Items at reorder level', 'SELECT count(*) FROM items WHERE quantity<=reorder_level', '#/m/inventory/items');
    return {
      kpis: k, queue: q,
      attendance: may('attendance') ? all("SELECT date label, round(sum(status IN ('Present','Late'))*100.0/count(*),1) value FROM attendance WHERE status<>'Excused' GROUP BY date ORDER BY date DESC LIMIT 14").reverse() : null,
      calendar: all("SELECT title,starts_on,kind FROM calendar_entries WHERE audience<>'Students' AND coalesce(ends_on,starts_on)>=? ORDER BY starts_on LIMIT 6", today()),
      tasks: u.employee_id ? all("SELECT title,due_on,priority FROM tasks WHERE assignee_id=? AND status<>'Done' ORDER BY due_on LIMIT 5", u.employee_id) : [],
    };
  },
  'analytics'(b, u) {
    need(u, 'analytics', 1);
    const pid = Number(b.program_id) || 0, P = c => pid ? `AND ${c}=${pid}` : '', o = {};
    o.funnel = [['Enquiries', `SELECT count(*) FROM enquiries WHERE 1=1 ${P('program_id')}`], ['Applications', `SELECT count(*) FROM applications WHERE 1=1 ${P('program_id')}`], ['Offers', `SELECT count(*) FROM applications WHERE status IN ('Offered','Admitted') ${P('program_id')}`], ['Admitted', `SELECT count(*) FROM applications WHERE status='Admitted' ${P('program_id')}`]].map(([label, s]) => ({ label, value: countOf(s) }));
    o.sources = all(`SELECT source label,count(*) value FROM enquiries WHERE source IS NOT NULL ${P('program_id')} GROUP BY source ORDER BY value DESC`);
    o.programs = all(`SELECT p.code label,count(s.id) value FROM programs p JOIN batches b ON b.program_id=p.id JOIN students s ON s.batch_id=b.id AND s.status='Active' WHERE 1=1 ${P('p.id')} GROUP BY p.id ORDER BY value DESC`);
    o.collections = all(`SELECT substr(y.paid_on,1,7) label,sum(y.amount) value FROM payments y JOIN students s ON s.id=y.student_id JOIN batches b ON b.id=s.batch_id WHERE y.reversed=0 ${P('b.program_id')} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`).reverse();
    o.dues = all(`SELECT p.code label,sum(i.balance) value FROM invoices i JOIN students s ON s.id=i.student_id JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE i.balance>0 ${P('p.id')} GROUP BY p.id ORDER BY value DESC`);
    o.attendance = all(`SELECT c.code label,round(sum(a.status IN ('Present','Late'))*100.0/count(*),1) value FROM attendance a JOIN courses c ON c.id=a.course_id WHERE a.status<>'Excused' ${P('c.program_id')} GROUP BY c.id ORDER BY value LIMIT 10`);
    const g = {}; for (const s of all(`SELECT s.id FROM students s JOIN batches b ON b.id=s.batch_id WHERE s.status='Active' ${P('b.program_id')}`)) for (const m of results(s.id).semesters) for (const c of m.courses) g[c.grade] = (g[c.grade] || 0) + 1;
    o.grades = GRADES.map(x => ({ label: x[1], value: g[x[1]] || 0 }));
    o.placements = all(`SELECT a.status label,count(*) value FROM drive_applications a JOIN students s ON s.id=a.student_id JOIN batches b ON b.id=s.batch_id WHERE 1=1 ${P('b.program_id')} GROUP BY a.status ORDER BY value DESC`);
    return o;
  },
};
// Read-only actions are not written to the audit trail
const READS = new Set(['pipeline', 'campaign.report', 'roles.get', 'settings.get', 'attendance.sheet', 'attendance.summary', 'exam.sheet', 'results', 'completion.check', 'obe.attainment', 'trial', 'koha.search', 'hostel.occupancy', 'election.list', 'survey.open', 'survey.results', 'inbox', 'inbox.read', 'portal.student', 'portal.faculty', 'portal.applicant', 'timetable.grid', 'calendar.month', 'dashboard', 'analytics']);
const ASYNC = new Set(['koha.search', 'outbox.flush']);

module.exports = { hooks, actions, READS, ASYNC, results, notify, refreshInvoice, post, row, next };
