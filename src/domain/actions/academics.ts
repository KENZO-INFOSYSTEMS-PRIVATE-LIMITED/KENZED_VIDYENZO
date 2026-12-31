import crypto from 'node:crypto';
import { all, get, run, val, insert, update, setting, next, today } from '../../core/db';
import { fail, need, ownCourse } from '../../core/auth';
import { year, row, isDate, countOf, notify, studentUser, roster, results, clearance } from '../helpers';

export const actions: Record<string, (b: any, u: any) => any> = {
  /* Attendance */
  'attendance.sheet'(b, u) {
    need(u, 'attendance'); ownCourse(u, b.course_id);
    if (!isDate(b.date)) fail('Choose a date.');
    const have = Object.fromEntries(all('SELECT student_id,status FROM attendance WHERE course_id=? AND date=?', b.course_id, b.date).map(r => [r.student_id, r.status]));
    return { saved: Object.keys(have).length > 0, rows: roster(b.course_id).map(s => ({ ...s, status: have[s.id] || 'Present' })) };
  },
  'attendance.save'(b, u) {
    need(u, 'attendance'); ownCourse(u, b.course_id);
    if (!isDate(b.date) || b.date > today()) fail('Attendance cannot be marked for a future date.');
    const ok = new Set(roster(b.course_id).map(s => s.id));
    let n = 0;
    for (const r of b.rows || []) {
      if (!ok.has(r.id) || !['Present', 'Absent', 'Late', 'Excused'].includes(r.status)) fail('The class list has changed. Reload the sheet.');
      run('INSERT INTO attendance(date,course_id,student_id,status,created_by) VALUES(?,?,?,?,?) ON CONFLICT(course_id,student_id,date) DO UPDATE SET status=excluded.status', b.date, b.course_id, r.id, r.status, u.id);
      n++;
    }
    return { message: `Attendance saved for ${n} students.` };
  },
  'attendance.summary'(b, u) {
    need(u, 'attendance', 1);
    const min = Number(setting('attendance_min', 75));
    const rows = all(`SELECT s.id,s.roll_no,s.name,b.name batch, count(*) classes, count(*) FILTER (WHERE a.status IN ('Present','Late')) attended FROM attendance a JOIN students s ON s.id=a.student_id JOIN batches b ON b.id=s.batch_id
      WHERE a.status<>'Excused' AND s.status='Active' ${b.course_id ? 'AND a.course_id=' + (Number(b.course_id) || -1) : ''} GROUP BY s.id,b.name ORDER BY count(*) FILTER (WHERE a.status IN ('Present','Late'))*1.0/count(*),s.roll_no`);
    return { min, rows: rows.map(r => ({ ...r, pct: Math.round(r.attended / r.classes * 1000) / 10 })) };
  },

  /* Assignments & exams */
  'submission.grade'(b, u) {
    need(u, 'assignments');
    const s = row('submissions', b.id), a = row('assignments', s.assignment_id);
    ownCourse(u, a.course_id);
    const m = Number(b.marks);
    if (!(m >= 0 && m <= a.max_marks)) fail(`Marks must be between 0 and ${a.max_marks}.`);
    update('submissions', s.id, { marks: m, feedback: b.feedback, status: 'Graded' });
    notify([studentUser(s.student_id)], 'Assignment graded', `${a.title}: ${m}/${a.max_marks}`, '#/m/assignments/submissions');
    return { message: 'Grade saved.' };
  },
  'exam.sheet'(b, u) {
    need(u, 'exams');
    const x = row('exams', b.exam_id, 'exam');
    ownCourse(u, x.course_id);
    const have = Object.fromEntries(all('SELECT m.student_id,m.marks,m.absent FROM marks m WHERE exam_id=?', x.id).map(r => [r.student_id, r]));
    return { exam: x, rows: roster(x.course_id).map(s => ({ ...s, marks: have[s.id] ? have[s.id].marks : null, absent: have[s.id] ? have[s.id].absent : 0 })) };
  },
  'exam.save'(b, u) {
    need(u, 'exams');
    const x = row('exams', b.exam_id, 'exam');
    ownCourse(u, x.course_id);
    if (x.published) fail('This result is already published.');
    const ok = new Map(roster(x.course_id).map(s => [s.id, s.name]));
    let n = 0;
    for (const r of b.rows || []) {
      if (!ok.has(r.id)) fail('The class list has changed. Reload the sheet.');
      if (!r.absent && (r.marks === null || r.marks === '')) {
        run('DELETE FROM marks WHERE exam_id=? AND student_id=?', x.id, r.id);
        continue;
      }
      const m = r.absent ? 0 : Number(r.marks);
      if (!(m >= 0 && m <= x.max_marks)) fail(`${ok.get(r.id)}: marks must be between 0 and ${x.max_marks}.`);
      run('INSERT INTO marks(exam_id,student_id,marks,absent,created_by) VALUES(?,?,?,?,?) ON CONFLICT(exam_id,student_id) DO UPDATE SET marks=excluded.marks,absent=excluded.absent', x.id, r.id, m, r.absent ? 1 : 0, u.id);
      n++;
    }
    return { message: `Marks saved for ${n} students.` };
  },
  'exam.publish'(b, u) {
    need(u, 'exams');
    const x = row('exams', b.id, 'exam');
    ownCourse(u, x.course_id);
    if (x.published) fail('Already published.');
    const list = roster(x.course_id);
    const missing = list.filter(s => !val('SELECT 1 FROM marks WHERE exam_id=? AND student_id=?', x.id, s.id)).length;
    if (!list.length) fail('No students take this course at the moment.');
    if (missing) fail(`${missing} students have no marks yet. Enter marks or mark them absent.`);
    update('exams', x.id, { published: 1 });
    notify(list.map(s => studentUser(s.id)), 'Result published', x.name, '#/m/exams/marksheet');
    return { message: 'Result published.' };
  },
  results(b, u) {
    const sid = u.kind === 'student' ? u.student_id : Number(b.student_id);
    if (u.kind !== 'student') need(u, 'exams', 1);
    const s = row('students', sid, 'student');
    return { student: { id: s.id, name: s.name, roll_no: s.roll_no }, ...results(sid) };
  },
  'completion.check'(b, u) {
    need(u, 'completion', 1);
    return clearance(b.student_id);
  },
  'completion.complete'(b, u) {
    need(u, 'completion');
    const c = clearance(b.student_id);
    if (c.done) fail('This student has already completed.');
    if (!c.ready) fail('Every clearance item must be complete first.');
    insert('completions', { student_id: c.student.id, completed_on: today(), cgpa: c.cgpa, credits: c.credits, remarks: b.remarks, created_by: u.id });
    const s = row('students', c.student.id), p = val('SELECT program_id FROM batches WHERE id=?', s.batch_id);
    update('students', s.id, { status: 'Graduated' });
    insert('alumni', { name: s.name, student_id: s.id, email: s.email, phone: s.phone, program_id: p, graduation_year: Number(year()) });
    return { message: `${s.name} has graduated and was added to the alumni list.` };
  },
  'obe.attainment'(b, u) {
    need(u, 'obe', 1);
    const c = row('courses', b.course_id, 'course'), target = Number(setting('co_target', 60));
    const cos = all("SELECT * FROM outcomes WHERE kind='CO' AND course_id=? ORDER BY code", c.id).map((o: any) => {
      const r = get(`SELECT count(*) n, count(*) FILTER (WHERE m.marks/x.max_marks*100>=?) hit FROM marks m JOIN exams x ON x.id=m.exam_id JOIN exam_outcomes l ON l.exam_id=x.id WHERE l.co_id=? AND x.published=1`, target, o.id);
      const pct = r.n ? r.hit / r.n * 100 : null;
      return { id: o.id, code: o.code, statement: o.statement, pct: pct === null ? null : Math.round(pct), level: pct === null ? null : pct >= 70 ? 3 : pct >= 60 ? 2 : pct >= 50 ? 1 : 0 };
    });
    const map = all("SELECT m.*,o.code po,o.statement FROM outcome_map m JOIN outcomes o ON o.id=m.po_id WHERE m.co_id IN (SELECT id FROM outcomes WHERE course_id=?) ORDER BY o.code", c.id);
    const pos: any = {};
    for (const m of map) {
      const co = cos.find(x => x.id === m.co_id);
      const p = pos[m.po_id] ||= { code: m.po, statement: m.statement, links: {}, num: 0, den: 0 };
      p.links[co.code] = Number(m.strength);
      if (co.level !== null) {
        p.num += co.level * m.strength;
        p.den += Number(m.strength);
      }
    }
    return { target, cos, pos: Object.values(pos as any[]).map((p: any) => ({ code: p.code, statement: p.statement, links: p.links, value: p.den ? Math.round(p.num / p.den * 100) / 100 : null })) };
  },

  /* Certificates & documents */
  'certificate.issue'(b, u) {
    need(u, 'certificates');
    const c = row('certificates', b.id);
    if (c.status !== 'Requested') fail('This request has already been handled.');
    if (['Provisional degree', 'Course completion'].includes(c.kind) && !val('SELECT 1 FROM completions WHERE student_id=?', c.student_id)) fail('Complete this student under Completion Management first.');
    if (['Transfer', 'Fee paid'].includes(c.kind) && countOf('SELECT count(*) FROM invoices WHERE student_id=? AND balance>0', c.student_id)) fail('This student still has unpaid fees.');
    const serial = next(`CERT-${year()}-`);
    update('certificates', c.id, { status: 'Issued', serial, issued_on: today(), verify_code: crypto.randomBytes(6).toString('hex').toUpperCase() });
    notify([studentUser(c.student_id)], 'Certificate ready', `${c.kind} certificate ${serial}`, '#/m/certificates/certificates');
    return { message: `${serial} issued.`, print: `/print/certificate/${c.id}` };
  },
  'certificate.reject'(b, u) {
    need(u, 'certificates');
    const c = row('certificates', b.id);
    if (c.status !== 'Requested') fail('This request has already been handled.');
    update('certificates', c.id, { status: 'Rejected' });
    notify([studentUser(c.student_id)], 'Certificate request rejected', c.kind);
    return { message: 'Request rejected.' };
  },
  'document.verify'(b, u) {
    need(u, 'certificates');
    if (!['Verified', 'Rejected'].includes(b.result)) fail('Choose a result.');
    update('student_documents', row('student_documents', b.id).id, { status: b.result });
    return { message: `Document ${b.result.toLowerCase()}.` };
  },
};
