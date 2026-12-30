import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';
import { DomainHelpers } from './helpers';

export interface EntityHook {
  before?: (r: any, old: any, u: SessionUser) => void;
  after?: (id: number, r: any, old: any, u: SessionUser) => void;
  remove?: (old: any, u: SessionUser) => void;
}

@Injectable()
export class HooksService {
  public readonly hooks: Record<string, EntityHook>;

  constructor(
    private readonly db: DatabaseService,
    private readonly h: DomainHelpers,
  ) {
    const { row, positive, countOf, range, notify, studentUser, employeeUser, roster, post, results, year } = {
      row: (t: string, id: unknown, what?: string) => h.row(t, id, what),
      positive: (n: unknown, what: string) => h.positive(n, what),
      countOf: (sql: string, ...p: any[]) => h.countOf(sql, ...p),
      range: (r: any, a: string, b: string) => h.range(r, a, b),
      notify: (ids: any[], t: string, b?: string, l?: string) => h.notify(ids, t, b, l),
      studentUser: (id: number) => h.studentUser(id),
      employeeUser: (id: number) => h.employeeUser(id),
      roster: (id: number) => h.roster(id),
      post: (d: string, k: string, dr: string, cr: string, a: number, n: string, s: string, u?: any) => h.post(d, k, dr, cr, a, n, s, u),
      results: (id: number) => h.results(id),
      year: () => h.year(),
    };

    this.hooks = {
      academic_years: {
        before: r => range(r, 'starts_on', 'ends_on'),
        after: (id, r) => {
          if (r.status === 'Current') db.run("UPDATE academic_years SET status='Closed' WHERE status='Current' AND id<>?", id);
        },
      },
      calendar_entries: { before: r => range(r, 'starts_on', 'ends_on') },
      timetable_slots: {
        before(r, old) {
          if (r.end_time <= r.start_time) fail('The class must end after it starts.');
          const c = row('courses', r.course_id);
          const b = row('batches', r.batch_id);
          if (c.program_id !== b.program_id) fail(`${c.code} does not belong to the program of batch ${b.name}.`);
          const x = db.get<any>(
            'SELECT * FROM timetable_slots WHERE day=? AND start_time<? AND end_time>? AND id<>? AND (batch_id=? OR faculty_id=? OR room_id=?)',
            r.day,
            r.end_time,
            r.start_time,
            old ? old.id : -1,
            r.batch_id,
            r.faculty_id,
            r.room_id,
          );
          if (x) {
            fail(
              `Clash on ${r.day} ${x.start_time}–${x.end_time}: ${
                x.batch_id === r.batch_id ? 'this batch already has a class' : x.faculty_id === r.faculty_id ? 'this teacher is already in class' : 'this room is already in use'
              }.`,
            );
          }
        },
      },
      students: {
        before(r, old) {
          if (!old) {
            const b = db.get<any>('SELECT b.*,p.code FROM batches b JOIN programs p ON p.id=b.program_id WHERE b.id=?', r.batch_id);
            r.roll_no = db.next(`${b.code}${year().slice(2)}`, 3);
            r.admitted_on ||= db.today();
          }
          if (!old || old.batch_id !== r.batch_id) {
            const b = row('batches', r.batch_id);
            if (b.capacity && countOf("SELECT count(*) FROM students WHERE batch_id=? AND status='Active'", b.id) >= b.capacity) {
              fail(`Batch ${b.name} is full (${b.capacity}).`);
            }
          }
        },
      },
      employees: {
        before(r, old) {
          if (!old) r.emp_no = db.next('EMP', 4);
          if (r.bank_account && !/^\d{4}$/.test(r.bank_account)) fail('Store only the last 4 digits of the bank account.');
        },
      },
      applications: {
        before(r, old) {
          if (!old) {
            r.app_no = db.next(`APP-${year()}-`);
            r.status = 'Submitted';
          }
        },
      },
      fee_structures: {
        before(r) {
          r.total = db.money(['tuition', 'lab', 'library', 'exam', 'other'].reduce((a, k) => a + (r[k] || 0), 0));
          for (const k of ['tuition', 'lab', 'library', 'exam', 'other']) if (r[k] < 0) fail('Fee amounts cannot be negative.');
        },
      },
      exams: {
        before(r, old) {
          if (old && old.published) fail('This result is published, so the exam can no longer be changed.');
          positive(r.max_marks, 'Maximum marks');
          positive(r.weight, 'Weight');
          if (old && countOf('SELECT count(*) FROM marks WHERE exam_id=? AND marks>?', old.id, r.max_marks)) {
            fail('Some marks already entered are above this maximum.');
          }
          const w = countOf('SELECT coalesce(sum(weight),0) FROM exams WHERE course_id=? AND id<>?', r.course_id, old ? old.id : -1);
          if (w + r.weight > 100) fail(`Exam weights for a course cannot pass 100%. ${100 - w}% is left.`);
        },
        remove(old) {
          if (old.published) fail('A published exam cannot be deleted.');
        },
      },
      assignments: {
        before: r => {
          positive(r.max_marks, 'Maximum marks');
        },
        after(id, r, old) {
          if (!old) notify(roster(r.course_id).map(s => studentUser(s.id)), 'New assignment', `${r.title}, due ${r.due_on}`, '#/m/assignments/assignments');
        },
      },
      submissions: {
        before(r, old) {
          if (old) return;
          const a = row('assignments', r.assignment_id);
          if (!roster(a.course_id).some(s => s.id === r.student_id)) fail('This assignment is not for your batch.');
          if (!r.answer && !r.file_id) fail('Write an answer or attach a file.');
          r.submitted_on = db.today();
          r.status = db.today() > a.due_on ? 'Late' : 'Submitted';
        },
      },
      outcomes: {
        before(r) {
          if (r.kind === 'CO' ? !r.course_id : !r.program_id) fail(r.kind === 'CO' ? 'A course outcome needs a course.' : 'A program outcome needs a program.');
        },
      },
      outcome_map: {
        before(r) {
          if (row('outcomes', r.co_id).kind !== 'CO' || row('outcomes', r.po_id).kind === 'CO') {
            fail('Map a course outcome (CO) to a program outcome (PO or PSO).');
          }
        },
      },
      exam_outcomes: {
        before(r) {
          const o = row('outcomes', r.co_id);
          const x = row('exams', r.exam_id);
          if (o.kind !== 'CO' || o.course_id !== x.course_id) fail('The outcome must be a CO of the same course as the exam.');
        },
      },
      certificates: {
        before(r, old) {
          if (!old) {
            r.status = 'Requested';
            r.serial = null;
          } else if (old.status === 'Issued') fail('An issued certificate cannot be changed.');
        },
      },
      student_documents: {
        before(r, old, u) {
          if (!old) r.status = 'Pending';
          if (r.file_id && u.kind === 'student' && db.val('SELECT owner_id FROM files WHERE id=?', r.file_id) !== u.id) {
            fail('Attach your own file.');
          }
        },
      },
      grievances: {
        after(id, r, old) {
          if (old && old.status !== r.status) {
            notify([r.student_id && studentUser(r.student_id), r.employee_id && employeeUser(r.employee_id)], 'Grievance updated', `${r.subject}: ${r.status}`, '#/m/grievance/grievances');
          }
          if (r.assigned_to_id && (!old || old.assigned_to_id !== r.assigned_to_id)) {
            notify([employeeUser(r.assigned_to_id)], 'Grievance assigned to you', r.subject, '#/m/grievance/grievances');
          }
        },
      },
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
      awards: {
        before(r, old) {
          if (old) return;
          const s = row('schemes', r.scheme_id);
          if (s.status !== 'Open' || (s.closes_on && s.closes_on < db.today())) fail('This scheme is closed.');
          r.status = 'Applied';
          r.amount = s.amount;
        },
      },
      contributions: {
        before: r => {
          positive(r.amount, 'Amount');
        },
        after: (id, r, _old, u) =>
          post(r.received_on, 'Receipt', r.mode === 'Cash' ? 'Cash' : 'Bank', 'Alumni contributions', r.amount, 'Alumni contribution', `CONTRIB-${id}`, u),
      },
      elections: {
        before(r, old) {
          if (!old) {
            r.status = 'Draft';
            r.turnout = 0;
          } else if (old.status !== 'Draft') fail('This election has started and can no longer be changed.');
        },
        remove(old) {
          if (old.status !== 'Draft') fail('Only draft elections can be deleted.');
        },
      },
      candidates: {
        before(r, old) {
          if (row('elections', r.election_id).status !== 'Draft') fail('Voting has started, so candidates are locked.');
          if (!old) r.votes = 0;
        },
        remove(old) {
          if (row('elections', old.election_id).status !== 'Draft') fail('Voting has started, so candidates are locked.');
        },
      },
      survey_questions: {
        before(r) {
          if (countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', r.survey_id)) fail('People have already responded, so the questions are locked.');
        },
        remove(old) {
          if (countOf('SELECT count(*) FROM survey_answers WHERE question_id=?', old.id)) fail('This question already has answers.');
        },
      },
      surveys: {
        before(r, old) {
          if (old && old.anonymous !== r.anonymous && countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', old.id)) {
            fail('Anonymity cannot change once people have responded.');
          }
        },
        remove(old) {
          if (countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', old.id)) fail('This survey has responses. Close it instead.');
        },
      },
      leaves: {
        before(r, old) {
          range(r, 'from_date', 'to_date');
          if (old && old.status !== 'Pending') fail('This request has already been decided.');
          let n = 0;
          for (let d = r.from_date; d <= r.to_date; d = db.addDays(d, 1)) {
            if (new Date(d + 'T12:00:00').getDay()) n++;
            if (n > 200) fail('That leave is too long.');
          }
          if (!n) fail('Those dates contain no working days.');
          if (db.val("SELECT 1 FROM leaves WHERE employee_id=? AND status<>'Rejected' AND from_date<=? AND to_date>=? AND id<>?", r.employee_id, r.to_date, r.from_date, old ? old.id : -1)) {
            fail('There is already a leave request for these dates.');
          }
          r.days = n;
          r.status = 'Pending';
        },
      },
      tasks: {
        after(_id, r, old, u) {
          if (!old || old.assignee_id !== r.assignee_id) {
            if (r.assignee_id !== u.employee_id) notify([employeeUser(r.assignee_id)], 'New task', r.title, '#/m/tasks/board');
          }
        },
      },
      committee_members: {
        before(r) {
          if (!r.employee_id === !r.student_id) fail('Choose either a staff member or a student.');
        },
      },
      vouchers: {
        before(r) {
          positive(r.amount, 'Amount');
          if (r.debit_id === r.credit_id) fail('Debit and credit must be different ledgers.');
          r.voucher_no = db.next(`VCH-${year()}-`, 5);
          r.source = 'Manual';
        },
      },
      items: {
        before(r, old) {
          if (!old) r.quantity = 0;
        },
      },
      stock_moves: {
        before(r) {
          positive(r.quantity, 'Quantity');
          const i = row('items', r.item_id);
          if (r.kind !== 'Receipt' && i.quantity < r.quantity) fail(`Only ${i.quantity} ${i.unit || ''} of ${i.name} in stock.`);
        },
        after(_id, r) {
          db.run('UPDATE items SET quantity=quantity+? WHERE id=?', r.kind === 'Receipt' ? r.quantity : -r.quantity, r.item_id);
        },
      },
      books: {
        before(r, old) {
          positive(r.copies, 'Copies');
          const out = old ? countOf("SELECT count(*) FROM loans WHERE book_id=? AND status='Issued'", old.id) : 0;
          if (r.copies < out) fail(`${out} copies are on loan.`);
          r.available = r.copies - out;
        },
      },
      loans: {
        before(r) {
          const b = row('books', r.book_id);
          const limit = Number(db.setting('loan_limit', '3'));
          if (b.available < 1) fail('All copies of this book are on loan.');
          if (row('students', r.student_id).status !== 'Active') fail('This student is not active.');
          if (countOf("SELECT count(*) FROM loans WHERE student_id=? AND status='Issued'", r.student_id) >= limit) {
            fail(`This student already has ${limit} books.`);
          }
          Object.assign(r, { issued_on: db.today(), due_on: db.addDays(db.today(), Number(db.setting('loan_days', '14'))), fine: 0, status: 'Issued' });
        },
        after(_id, r) {
          db.run('UPDATE books SET available=available-1 WHERE id=?', r.book_id);
        },
      },
      hostel_allocations: {
        before(r) {
          const m = row('hostel_rooms', r.room_id, 'room');
          if (m.status !== 'Available') fail('This room is under maintenance.');
          if (db.val("SELECT 1 FROM hostel_allocations WHERE student_id=? AND status='Active'", r.student_id)) fail('This student already has a bed.');
          if (countOf("SELECT count(*) FROM hostel_allocations WHERE room_id=? AND status='Active'", m.id) >= m.beds) fail('This room is full.');
          const ht = row('hostels', m.hostel_id);
          const g = row('students', r.student_id).gender;
          if ((ht.kind === 'Women' && g === 'Male') || (ht.kind === 'Men' && g === 'Female')) fail(`${ht.name} is a ${ht.kind.toLowerCase()}'s hostel.`);
          r.status = 'Active';
        },
        remove(old) {
          if (old.status === 'Active') fail('Vacate the bed first.');
        },
      },
      transport_allocations: {
        before(r, old) {
          if (old && old.route_id === r.route_id) return;
          const v = db.get<{ seats: number }>('SELECT v.seats FROM routes r JOIN vehicles v ON v.id=r.vehicle_id WHERE r.id=?', r.route_id);
          if (!v) fail('Assign a vehicle to this route first.');
          if (countOf('SELECT count(*) FROM transport_allocations WHERE route_id=?', r.route_id) >= v.seats) fail('Every seat on this route is taken.');
        },
      },
      visitors: {
        before(r, old) {
          if (!old) {
            r.in_at = db.now();
            r.badge_no ||= db.next('V-', 4);
          }
        },
        after(_id, r, old) {
          if (!old && r.meeting_id) notify([employeeUser(r.meeting_id)], 'Visitor at reception', `${r.name}: ${r.purpose}`);
        },
      },
      gate_passes: {
        before(r) {
          if (r.return_by < r.leave_on) fail('The return date cannot be before the leave date.');
          r.status = 'Requested';
        },
      },
      events: {
        before(r) {
          if (r.room_id && r.capacity) {
            const m = row('rooms', r.room_id);
            if (m.capacity && r.capacity > m.capacity) fail(`${m.name} holds ${m.capacity} people.`);
          }
        },
      },
      event_registrations: {
        before(r, old, u) {
          if (old) return;
          const e = row('events', r.event_id, 'event');
          if (u.kind === 'student' && e.status !== 'Open for registration') fail('Registration is not open for this event.');
          if (e.capacity && countOf('SELECT count(*) FROM event_registrations WHERE event_id=?', e.id) >= e.capacity) fail('This event is full.');
          if (u.kind === 'student') r.attended = 0;
        },
      },
      users: {
        before(r, old, u) {
          if (u.role !== 'admin') fail('Only an administrator can change logins.', 403);
          if (old.id === u.id && (!r.active || r.role !== 'admin')) fail('You cannot remove your own administrator access.');
          if (old.student_id && r.role !== 'student') fail('A student login must keep the Student role.');
          if (!old.student_id && r.role === 'student') fail('Create student logins from the student record.');
        },
        after(id, r, old) {
          if (!r.active || r.role !== old.role) db.run('DELETE FROM sessions WHERE user_id=?', id);
        },
      },
    };
  }
}
