import { ENTITIES } from '@vidyenzo/shared';
import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import { GRADES, type DomainHelpers } from '../helpers';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createPortalsActions(db: DatabaseService, auth: AuthService, h: DomainHelpers) {
  return {
    'portal.student'(b: any, u: SessionUser) {
      const sid = u.kind === 'student' ? u.student_id! : Number(b.student_id);
      h.canSeeStudent(u, sid);
      const s =
        db.get<any>(
          'SELECT s.id,s.name,s.roll_no,s.batch_id,b.name batch,b.semester,p.name program FROM students s JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE s.id=?',
          sid,
        ) || fail('Choose a student.');
      const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
      const r = h.results(sid);
      const mine = u.kind === 'student';
      const may = (m: string) => mine || auth.level(u, m) > 0;
      return {
        student: s,
        day,
        cgpa: may('exams') ? r.cgpa : null,
        attendance: h.attendancePct(sid),
        min: Number(db.setting('attendance_min', '75')),
        due: may('fees') ? db.money(db.val<number>('SELECT coalesce(sum(balance),0) FROM invoices WHERE student_id=? AND balance>0', sid)) : null,
        loans: db.all("SELECT b.title,l.due_on FROM loans l JOIN books b ON b.id=l.book_id WHERE l.student_id=? AND l.status='Issued'", sid),
        classes: db.all(
          'SELECT t.start_time,t.end_time,c.name course,r.name room,e.name faculty FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN employees e ON e.id=t.faculty_id WHERE t.batch_id=? AND t.day=? ORDER BY t.start_time',
          s.batch_id,
          day,
        ),
        assignments: db.all(
          'SELECT a.id,a.title,a.due_on,c.code FROM assignments a JOIN courses c ON c.id=a.course_id JOIN batches b ON b.program_id=c.program_id AND b.semester=c.semester WHERE b.id=? AND a.due_on>=? AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.assignment_id=a.id AND x.student_id=?) ORDER BY a.due_on LIMIT 6',
          s.batch_id,
          db.addDays(db.today(), -7),
          sid,
        ),
        upcoming: db.all("SELECT title,starts_on,kind FROM calendar_entries WHERE audience<>'Staff' AND starts_on>=? ORDER BY starts_on LIMIT 5", db.today()),
        votes: mine ? h.countOf("SELECT count(*) FROM elections e WHERE status='Open' AND NOT EXISTS(SELECT 1 FROM election_voters v WHERE v.election_id=e.id AND v.student_id=?)", sid) : 0,
        surveys: mine ? h.openSurveys(u).length : 0,
      };
    },
    'portal.faculty'(b: any, u: SessionUser) {
      if (u.kind !== 'employee') fail('Not allowed.', 403);
      let eid = u.employee_id;
      if (b.employee_id && Number(b.employee_id) !== eid) {
        auth.need(u, 'facultyportal', 1);
        eid = Number(b.employee_id);
      }
      const e = db.get('SELECT id,name,designation FROM employees WHERE id=?', eid) || fail('Choose a staff member.');
      const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
      return {
        employee: e,
        day,
        classes: db.all(
          'SELECT t.start_time,t.end_time,t.course_id,c.name course,r.name room,b.name batch,(SELECT count(*) FROM attendance a WHERE a.course_id=t.course_id AND a.date=?) marked FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN batches b ON b.id=t.batch_id WHERE t.faculty_id=? AND t.day=? ORDER BY t.start_time',
          db.today(),
          eid,
          day,
        ),
        courses: db.all(
          "SELECT c.id,c.code,c.name,c.semester,(SELECT count(*) FROM students s JOIN batches b ON b.id=s.batch_id WHERE b.program_id=c.program_id AND b.semester=c.semester AND s.status='Active') students FROM courses c WHERE c.faculty_id=? ORDER BY c.code",
          eid,
        ),
        grading: db.all("SELECT a.title,count(*) n FROM submissions s JOIN assignments a ON a.id=s.assignment_id JOIN courses c ON c.id=a.course_id WHERE c.faculty_id=? AND s.status<>'Graded' GROUP BY a.id", eid),
        exams: db.all('SELECT x.id,x.name,x.held_on FROM exams x JOIN courses c ON c.id=x.course_id WHERE c.faculty_id=? AND x.published=0 ORDER BY x.held_on', eid),
        tasks: db.all("SELECT id,title,due_on,priority,status FROM tasks WHERE assignee_id=? AND status<>'Done' ORDER BY due_on LIMIT 8", eid),
      };
    },
    'portal.applicant'(_b: any, u: SessionUser) {
      if (u.kind === 'applicant') {
        return db.get('SELECT a.id,a.app_no,a.name,a.status,p.name program FROM applications a LEFT JOIN programs p ON p.id=a.program_id WHERE a.user_id=?', u.id) || fail('No application found.');
      }
      auth.need(u, 'admission', 1);
      return {
        staff: true,
        open: db.setting('admissions_open') === '1',
        counts: db.all('SELECT status label,count(*) value FROM applications WHERE user_id IS NOT NULL GROUP BY status'),
      };
    },
    'timetable.grid'(b: any, u: SessionUser) {
      let w: string;
      let p: any;
      if (u.kind === 'student') {
        w = 't.batch_id=?';
        p = u.batch_id;
      } else if (b.batch_id && auth.level(u, 'timetable')) {
        w = 't.batch_id=?';
        p = b.batch_id;
      } else {
        w = 't.faculty_id=?';
        p = u.employee_id;
      }
      return db.all(
        `SELECT t.day,t.start_time,t.end_time,c.code,c.name course,r.name room,e.name faculty,b.name batch FROM timetable_slots t JOIN courses c ON c.id=t.course_id JOIN rooms r ON r.id=t.room_id JOIN employees e ON e.id=t.faculty_id JOIN batches b ON b.id=t.batch_id WHERE ${w} ORDER BY t.start_time`,
        p,
      );
    },
    'calendar.month'(b: any, u: SessionUser) {
      if (!/^\d{4}-\d{2}$/.test(b.month || '')) fail('Choose a month.');
      const a = auth.access(u, ENTITIES.calendar_entries);
      if (!a.where) fail('Not allowed.', 403);
      return db.all(
        `SELECT t.id,t.title,t.kind,t.starts_on,coalesce(t.ends_on,t.starts_on) ends_on FROM calendar_entries t WHERE ${a.where} AND t.starts_on<=? AND coalesce(t.ends_on,t.starts_on)>=? ORDER BY t.starts_on`,
        b.month + '-31',
        b.month + '-01',
      );
    },
    dashboard(_b: any, u: SessionUser) {
      if (u.kind !== 'employee') fail('Not allowed.', 403);
      const may = (m: string) => auth.level(u, m) > 0;
      const k: any[] = [];
      const add = (m: string, label: string, value: number, link: string, unit?: string) => may(m) && k.push({ label, value, link, unit });
      add('students', 'Active students', h.countOf("SELECT count(*) FROM students WHERE status='Active'"), '#/m/students/students');
      add('fees', 'Fees outstanding', db.money(db.val<number>('SELECT coalesce(sum(balance),0) FROM invoices WHERE balance>0')), '#/m/fees/invoices', '₹');
      add('admission', 'Applications in progress', h.countOf("SELECT count(*) FROM applications WHERE status NOT IN ('Admitted','Rejected')"), '#/m/admission/pipeline');
      add('employees', 'Staff', h.countOf("SELECT count(*) FROM employees WHERE status<>'Left'"), '#/m/employees/employees');
      add('library', 'Books on loan', h.countOf("SELECT count(*) FROM loans WHERE status='Issued'"), '#/m/library/loans');
      add('hostel', 'Hostel beds in use', h.countOf("SELECT count(*) FROM hostel_allocations WHERE status='Active'"), '#/m/hostel/occupancy');
      const q: any[] = [];
      const todo = (m: string, label: string, sql: string, link: string, ...p: any[]) => {
        if (auth.level(u, m) < 1) return;
        const n = h.countOf(sql, ...p);
        if (n) q.push({ label, n, link });
      };
      todo('hr', 'Leave requests to decide', "SELECT count(*) FROM leaves WHERE status='Pending'", '#/m/hr/leaves?status=Pending');
      todo('certificates', 'Certificate requests', "SELECT count(*) FROM certificates WHERE status='Requested'", '#/m/certificates/certificates?status=Requested');
      todo('grievance', 'Open grievances', "SELECT count(*) FROM grievances WHERE status='Open'", '#/m/grievance/grievances?status=Open');
      todo('gate', 'Gate passes to decide', "SELECT count(*) FROM gate_passes WHERE status='Requested'", '#/m/gate/gate_passes?status=Requested');
      todo('scholarship', 'Scholarship applications', "SELECT count(*) FROM awards WHERE status='Applied'", '#/m/scholarship/awards?status=Applied');
      todo('enquiries', 'Enquiry follow-ups due', "SELECT count(*) FROM enquiries WHERE status IN ('New','Contacted','Interested') AND follow_up_on<=?", '#/m/enquiries/enquiries', db.today());
      todo('fees', 'Overdue invoices', 'SELECT count(*) FROM invoices WHERE balance>0 AND due_on<?', '#/m/fees/invoices', db.today());
      todo('library', 'Overdue books', "SELECT count(*) FROM loans WHERE status='Issued' AND due_on<?", '#/m/library/loans?status=Issued', db.today());
      todo('inventory', 'Items at reorder level', 'SELECT count(*) FROM items WHERE quantity<=reorder_level', '#/m/inventory/items');
      return {
        kpis: k,
        queue: q,
        attendance: may('attendance')
          ? db.all("SELECT date label, round(sum(status IN ('Present','Late'))*100.0/count(*),1) value FROM attendance WHERE status<>'Excused' GROUP BY date ORDER BY date DESC LIMIT 14").reverse()
          : null,
        calendar: db.all("SELECT title,starts_on,kind FROM calendar_entries WHERE audience<>'Students' AND coalesce(ends_on,starts_on)>=? ORDER BY starts_on LIMIT 6", db.today()),
        tasks: u.employee_id ? db.all("SELECT title,due_on,priority FROM tasks WHERE assignee_id=? AND status<>'Done' ORDER BY due_on LIMIT 5", u.employee_id) : [],
      };
    },
    analytics(b: any, u: SessionUser) {
      auth.need(u, 'analytics', 1);
      const pid = Number(b.program_id) || 0;
      const P = (c: string) => (pid ? `AND ${c}=${pid}` : '');
      const o: any = {};
      o.funnel = [
        ['Enquiries', `SELECT count(*) FROM enquiries WHERE 1=1 ${P('program_id')}`],
        ['Applications', `SELECT count(*) FROM applications WHERE 1=1 ${P('program_id')}`],
        ['Offers', `SELECT count(*) FROM applications WHERE status IN ('Offered','Admitted') ${P('program_id')}`],
        ['Admitted', `SELECT count(*) FROM applications WHERE status='Admitted' ${P('program_id')}`],
      ].map(([label, s]) => ({ label, value: h.countOf(s) }));
      o.sources = db.all(`SELECT source label,count(*) value FROM enquiries WHERE source IS NOT NULL ${P('program_id')} GROUP BY source ORDER BY value DESC`);
      o.programs = db.all(`SELECT p.code label,count(s.id) value FROM programs p JOIN batches b ON b.program_id=p.id JOIN students s ON s.batch_id=b.id AND s.status='Active' WHERE 1=1 ${P('p.id')} GROUP BY p.id ORDER BY value DESC`);
      o.collections = db.all(`SELECT substr(y.paid_on,1,7) label,sum(y.amount) value FROM payments y JOIN students s ON s.id=y.student_id JOIN batches b ON b.id=s.batch_id WHERE y.reversed=0 ${P('b.program_id')} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`).reverse();
      o.dues = db.all(`SELECT p.code label,sum(i.balance) value FROM invoices i JOIN students s ON s.id=i.student_id JOIN batches b ON b.id=s.batch_id JOIN programs p ON p.id=b.program_id WHERE i.balance>0 ${P('p.id')} GROUP BY p.id ORDER BY value DESC`);
      o.attendance = db.all(`SELECT c.code label,round(sum(a.status IN ('Present','Late'))*100.0/count(*),1) value FROM attendance a JOIN courses c ON c.id=a.course_id WHERE a.status<>'Excused' ${P('c.program_id')} GROUP BY c.id ORDER BY value LIMIT 10`);
      const g: Record<string, number> = {};
      for (const s of db.all<{ id: number }>(`SELECT s.id FROM students s JOIN batches b ON b.id=s.batch_id WHERE s.status='Active' ${P('b.program_id')}`)) {
        for (const m of h.results(s.id).semesters) {
          for (const c of m.courses) g[c.grade] = (g[c.grade] || 0) + 1;
        }
      }
      o.grades = GRADES.map(x => ({ label: x[1], value: g[x[1]] || 0 }));
      o.placements = db.all(`SELECT a.status label,count(*) value FROM drive_applications a JOIN students s ON s.id=a.student_id JOIN batches b ON b.id=s.batch_id WHERE 1=1 ${P('b.program_id')} GROUP BY a.status ORDER BY value DESC`);
      return o;
    },
  };
}
