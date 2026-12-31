import { Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from './database.service';
import { AuthService } from '../modules/auth/auth.service';
import { HooksService } from '../modules/actions/hooks';
import { ActionsService } from '../modules/actions/actions.service';

export const DEMO_PASSWORD = 'Vidyenzo@123';

@Injectable()
export class SeedService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly hooks: HooksService,
    private readonly actions: ActionsService,
  ) {}

  base(): void {
    const defaults: Record<string, string | number> = {
      institute_name: 'Your Institute',
      admissions_open: 1,
      attendance_min: 75,
      loan_days: 14,
      loan_limit: 3,
      fine_per_day: 2,
      co_target: 60,
      demo: 0,
    };
    for (const [k, v] of Object.entries(defaults)) this.db.setSetting(k, v);
    for (const [name, kind, tally_group] of [
      ['Cash', 'Asset', 'Cash-in-Hand'],
      ['Bank', 'Asset', 'Bank Accounts'],
      ['Fees receivable', 'Asset', 'Sundry Debtors'],
      ['Salaries payable', 'Liability', 'Current Liabilities'],
      ['Fee income', 'Income', 'Direct Incomes'],
      ['Alumni contributions', 'Income', 'Indirect Incomes'],
      ['Salaries', 'Expense', 'Indirect Expenses'],
      ['Scholarships', 'Expense', 'Indirect Expenses'],
    ]) {
      this.db.insert('ledgers', { name, kind, tally_group });
    }
  }

  /** Fills an empty database for a real institute and returns its administrator with a one-time password. */
  createInstitute(email: string, name: string): { username: string; password: string } {
    return this.db.tx(() => {
      this.base();
      this.db.setSetting('institute_name', name);
      return this.auth.createUser({ username: email, name: 'Administrator', role: 'admin' });
    });
  }

  seed(): string {
    const { db, auth } = this;
    const { hooks } = this.hooks;
    const { actions } = this.actions;

    let x = 20261;
    const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];

    const T = db.today();
    const D = (n: number) => db.addDays(T, n);
    const Y = Number(T.slice(0, 4));
    const sys: any = { id: null, role: 'admin', kind: 'employee', perms: new Proxy({}, { get: () => 2 }) };

    const add = (t: string, o: Record<string, any>): number => {
      const r = { ...o };
      const hk = hooks[t] || {};
      if (hk.before) hk.before(r, null, sys);
      const id = db.insert(t, r);
      if (hk.after) hk.after(id, r, null, sys);
      return id;
    };

    db.tx(() => {
      this.base();
      for (const [k, v] of Object.entries({
        demo: 1,
        institute_name: 'Sarayu Institute of Technology & Management',
        institute_address: '14 Knowledge Park Road, Sarayu Nagar (demo institute)',
        institute_phone: '+91 00000 00000',
        institute_email: 'office@sarayu.example',
      })) {
        db.setSetting(k, v);
      }

      const campus = add('campuses', { code: 'MAIN', name: 'Main campus', city: 'Sarayu Nagar', state: 'Demo State', affiliation: 'Demo Technical University' });
      const dep: Record<string, number> = {};
      for (const [c, n] of [['CSE', 'Computer Science'], ['ECE', 'Electronics'], ['MGT', 'Management'], ['SCI', 'Applied Sciences'], ['ADM', 'Administration']]) {
        dep[c] = add('departments', { code: c, name: n, campus_id: campus, status: 'Active' });
      }
      const ay = add('academic_years', { name: `${Y}-${String(Y + 1).slice(2)}`, starts_on: D(-150), ends_on: D(200), status: 'Current' });
      const rooms = [
        ['A-101', 'Classroom', 60],
        ['A-102', 'Classroom', 60],
        ['A-201', 'Classroom', 60],
        ['B-Lab 1', 'Lab', 40],
        ['B-Lab 2', 'Lab', 40],
        ['Seminar Hall', 'Seminar hall', 150],
        ['Main Auditorium', 'Auditorium', 500],
      ].map(([name, kind, capacity]) => add('rooms', { name, building: String(name)[0] === 'B' ? 'Block B' : 'Block A', kind, capacity, status: 'Available' }));

      const staff = (
        [
          ['Anita Deshmukh', 'ADM', 'Principal', 'principal', 165000],
          ['Rohan Mehta', 'ADM', 'System administrator', 'admin', 78000],
          ['Kavita Nair', 'ADM', 'Registrar', 'registrar', 92000],
          ['Suresh Pillai', 'ADM', 'Accounts officer', 'accounts', 70000],
          ['Farah Khan', 'ADM', 'HR officer', 'hr', 68000],
          ['Vikram Rao', 'CSE', 'Professor', 'faculty', 128000],
          ['Meera Iyer', 'CSE', 'Associate Professor', 'faculty', 104000],
          ['Arjun Bose', 'ECE', 'Assistant Professor', 'faculty', 82000],
          ['Neha Kulkarni', 'MGT', 'Associate Professor', 'faculty', 99000],
          ['Imran Sheikh', 'SCI', 'Assistant Professor', 'faculty', 80000],
          ['Divya Menon', 'CSE', 'Assistant Professor', 'faculty', 81000],
          ['Joseph Thomas', 'ADM', 'Librarian', 'librarian', 56000],
          ['Lakshmi Reddy', 'ADM', 'Hostel warden', 'warden', 48000],
          ['Dr. Sana Qureshi', 'ADM', 'Medical officer', 'medical', 88000],
          ['Karan Malhotra', 'ADM', 'Placement officer', 'placement', 74000],
          ['Pooja Verma', 'ADM', 'Front office executive', 'frontdesk', 36000],
        ] as Array<[string, string, string, string, number]>
      ).map(([name, d, designation, role, pay], i) => {
        const email = `${name.replace('Dr. ', '').toLowerCase().replace(' ', '.')}@sarayu.example`;
        const id = add('employees', {
          name,
          email,
          phone: `+91 90000 1${String(i).padStart(4, '0')}`,
          department_id: dep[d],
          designation,
          kind: role === 'faculty' ? 'Teaching' : 'Non-teaching',
          joined_on: D(-int(400, 3000)),
          basic_pay: pay,
          allowances: Math.round(pay * 0.2),
          deductions: Math.round(pay * 0.1),
          bank_account: String(1000 + i * 37),
          status: 'Active',
        });
        const user = auth.createUser({ username: email, name, role, employee_id: id, password: DEMO_PASSWORD }).id;
        return { id, user, role, name };
      });
      const by = (r: string) => staff.find(s => s.role === r)!.id;
      const [rao, iyer, bose, kulkarni, sheikh, menon] = staff.filter(s => s.role === 'faculty').map(s => s.id);
      db.update('departments', dep.CSE, { head_id: rao });
      db.update('departments', dep.MGT, { head_id: kulkarni });

      const P: Record<string, number> = {
        BTC: add('programs', { code: 'BTC', name: 'B.Tech Computer Science', department_id: dep.CSE, level: 'Undergraduate', semesters: 8, credits_required: 160, seats: 60, status: 'Active' }),
        BTE: add('programs', { code: 'BTE', name: 'B.Tech Electronics', department_id: dep.ECE, level: 'Undergraduate', semesters: 8, credits_required: 160, seats: 40, status: 'Active' }),
        MBA: add('programs', { code: 'MBA', name: 'Master of Business Administration', department_id: dep.MGT, level: 'Postgraduate', semesters: 4, credits_required: 80, seats: 40, status: 'Active' }),
        DCA: add('programs', { code: 'DCA', name: 'Diploma in Computer Applications', department_id: dep.CSE, level: 'Diploma', semesters: 2, credits_required: 12, seats: 30, status: 'Active' }),
      };
      const B = (
        [
          ['BTC', 3, 24, rao],
          ['BTE', 3, 16, bose],
          ['MBA', 1, 16, kulkarni],
          ['DCA', 2, 10, menon],
        ] as Array<[string, number, number, number]>
      ).map(([c, semester, n, mentor_id]) => ({
        c,
        n,
        semester,
        id: add('batches', { name: `${c} ${c === 'MBA' ? Y : Y - 1}-A`, program_id: P[c], academic_year_id: ay, semester, section: 'A', mentor_id, capacity: 60, status: 'Active' }),
      }));
      const C = (
        [
          ['CS301', 'Data Structures', 'BTC', 3, 4, 'Theory', rao],
          ['CS302', 'Database Systems', 'BTC', 3, 4, 'Theory', iyer],
          ['CS303', 'Operating Systems', 'BTC', 3, 4, 'Theory', menon],
          ['CS304', 'Database Lab', 'BTC', 3, 2, 'Lab', iyer],
          ['EC301', 'Signals and Systems', 'BTE', 3, 4, 'Theory', bose],
          ['EC302', 'Digital Circuits', 'BTE', 3, 4, 'Theory', bose],
          ['MA301', 'Engineering Mathematics III', 'BTE', 3, 4, 'Theory', sheikh],
          ['MB101', 'Principles of Management', 'MBA', 1, 4, 'Theory', kulkarni],
          ['MB102', 'Business Statistics', 'MBA', 1, 4, 'Theory', sheikh],
          ['CA201', 'Web Development', 'DCA', 2, 4, 'Theory', menon],
          ['CA202', 'Office Automation', 'DCA', 2, 4, 'Lab', iyer],
          ['CA203', 'Project', 'DCA', 2, 4, 'Project', rao],
        ] as Array<[string, string, string, number, number, string, number]>
      ).map(([code, name, p, semester, credits, kind, faculty_id]) => ({
        code,
        p,
        faculty_id,
        id: add('courses', { code, name, program_id: P[p], semester, credits, kind, faculty_id }),
      }));
      const cid = (c: string) => C.find(k => k.code === c)!.id;
      const bid = (c: string) => B.find(b => b.c === c)!.id;

      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const slots = [['09:00', '09:55'], ['10:00', '10:55'], ['11:15', '12:10'], ['12:15', '13:10'], ['14:00', '14:55']];
      C.forEach((c, ci) => {
        for (let k = 0, tries = 0; k < 3 && tries < 90; tries++) {
          const dd = days[(ci + k * 2 + tries) % 6];
          const sl = slots[(ci + k + Math.floor(tries / 6)) % 5];
          try {
            add('timetable_slots', { batch_id: bid(c.p), course_id: c.id, faculty_id: c.faculty_id, room_id: rooms[(ci + tries) % 5], day: dd, start_time: sl[0], end_time: sl[1] });
            k++;
          } catch (e: any) {
            if (!e.status) throw e;
          }
        }
      });

      const F = ['Aarav', 'Aditi', 'Ananya', 'Dev', 'Diya', 'Harsh', 'Ishaan', 'Isha', 'Kabir', 'Kriti', 'Manav', 'Maya', 'Nikhil', 'Nisha', 'Omkar', 'Priya', 'Rahul', 'Riya', 'Sahil', 'Sneha', 'Tanvi', 'Tushar', 'Varun', 'Zoya'];
      const women = new Set(['Aditi', 'Ananya', 'Diya', 'Isha', 'Kriti', 'Maya', 'Nisha', 'Priya', 'Riya', 'Sneha', 'Tanvi', 'Zoya']);
      const L = ['Sharma', 'Patel', 'Singh', 'Das', 'Joshi', 'Gupta', 'Fernandes', 'Ansari', 'Chauhan', 'Naidu', 'Banerjee', 'Kaur', 'Mishra', 'Shetty'];
      const used = new Set<string>();
      const person = () => {
        for (;;) {
          const f = pick(F);
          const n = `${f} ${pick(L)}`;
          if (!used.has(n)) {
            used.add(n);
            return { name: n, email: n.toLowerCase().replace(' ', '.') + '@student.example', gender: women.has(f) ? 'Female' : 'Male' };
          }
        }
      };

      const S: any[] = [];
      for (const b of B) {
        for (let i = 0; i < b.n; i++) {
          const p = person();
          S.push({
            ...p,
            c: b.c,
            ability: 45 + rnd() * 48,
            id: add('students', {
              ...p,
              phone: `+91 98000 ${String(20000 + S.length)}`,
              batch_id: b.id,
              dob: `${Y - int(18, 23)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`,
              category: pick(['General', 'General', 'OBC', 'SC', 'ST', 'EWS']),
              blood_group: pick(['A+', 'B+', 'O+', 'AB+', 'O-']),
              guardian_name: `${pick(['Ramesh', 'Sunita', 'Mahesh', 'Geeta'])} ${p.name.split(' ')[1]}`,
              guardian_phone: `+91 97000 ${String(30000 + S.length)}`,
              address: 'Demo address',
              admitted_on: D(-150),
              status: 'Active',
            }),
          });
        }
      }
      for (const b of B) {
        for (const s of S.filter(s => s.c === b.c).slice(0, 5)) {
          s.user = auth.createUser({ username: db.get<any>('SELECT roll_no FROM students WHERE id=?', s.id).roll_no, name: s.name, role: 'student', student_id: s.id, password: DEMO_PASSWORD }).id;
        }
      }
      const st = (i: number) => S[i].id;

      for (let n = 28, done = 0; n > 0 && done < 20; n--) {
        const d = D(-n);
        const w = new Date(d + 'T12:00:00').getDay();
        if (!w) continue;
        done++;
        for (const c of C) {
          if (db.get('SELECT 1 FROM timetable_slots WHERE course_id=? AND day=?', c.id, days[w - 1])) {
            for (const s of S.filter(s => s.c === c.p)) {
              db.insert('attendance', { date: d, course_id: c.id, student_id: s.id, status: rnd() < 0.6 + s.ability / 260 ? 'Present' : pick(['Absent', 'Absent', 'Late', 'Excused']) });
            }
          }
        }
      }

      for (const c of C) {
        const list =
          c.p === 'DCA'
            ? [['Internal', 40, 40, -40, 1], ['End-term', 60, 60, -12, 1]]
            : [['Mid-term', 50, 30, -25, 1], ['End-term', 100, 60, 21, 0]];
        for (const [kind, max_marks, weight, off, pub] of list as Array<[string, number, number, number, number]>) {
          const id = add('exams', { name: `${c.code} ${kind}`, course_id: c.id, kind, held_on: D(off), start_time: '10:00', room_id: rooms[5], max_marks, weight, published: 0 });
          if (pub) {
            for (const s of S.filter(s => s.c === c.p)) {
              db.insert('marks', {
                exam_id: id,
                student_id: s.id,
                marks: Math.max(c.p === 'DCA' ? Math.ceil(max_marks * 0.42) : 0, Math.min(max_marks, Math.round((max_marks * (s.ability + int(-10, 9))) / 100))),
                absent: 0,
              });
            }
            db.update('exams', id, { published: 1 });
          }
        }
      }

      const pos = ['Engineering knowledge', 'Problem analysis', 'Design of solutions', 'Modern tool usage', 'Communication'].map((s, i) =>
        add('outcomes', { kind: 'PO', code: `PO${i + 1}`, statement: s, program_id: P.BTC }),
      );
      for (const [code, list] of [
        ['CS301', ['Explain linear and non-linear structures', 'Analyse the cost of an algorithm', 'Choose a structure for a given problem']],
        ['CS302', ['Model data with ER diagrams', 'Write SQL for common tasks', 'Normalise a schema']],
      ] as Array<[string, string[]]>) {
        const ex = db.get<any>('SELECT id FROM exams WHERE course_id=? AND published=1', cid(code)).id;
        list.forEach((s, i) => {
          const co = add('outcomes', { kind: 'CO', code: `${code}.${i + 1}`, statement: s, course_id: cid(code) });
          add('exam_outcomes', { exam_id: ex, co_id: co });
          [0, 1, 2].forEach(k => add('outcome_map', { co_id: co, po_id: pos[(i + k) % 5], strength: String(3 - k) }));
        });
      }

      (
        [
          ['CS301', 'Implement a balanced tree', 6],
          ['CS302', 'ER model for a clinic', -2],
          ['EC301', 'Fourier series worksheet', 4],
          ['MB101', 'Case study: a family business', 9],
          ['CS303', 'Process scheduling report', 11],
        ] as Array<[string, string, number]>
      ).forEach(([c, title, off]) => {
        const id = add('assignments', { title, course_id: cid(c), due_on: D(off), max_marks: 20, instructions: 'Submit one document. Show your working.' });
        for (const s of S.filter(s => s.c === C.find(k => k.id === cid(c))!.p).slice(1, 8)) {
          const g = rnd() < 0.5;
          db.insert('submissions', { assignment_id: id, student_id: s.id, answer: 'Demo submission text.', submitted_on: D(-1), status: g ? 'Graded' : 'Submitted', marks: g ? int(9, 20) : null, feedback: g ? 'Clear working.' : null });
        }
      });

      for (const [c, sem, tuition, lab, library, exam, other] of [
        ['BTC', 3, 62000, 6000, 2000, 2500, 1500],
        ['BTE', 3, 58000, 6000, 2000, 2500, 1500],
        ['MBA', 1, 85000, 0, 3000, 3000, 2000],
        ['DCA', 2, 18000, 3000, 1000, 1200, 0],
      ] as Array<[string, number, number, number, number, number, number]>) {
        actions['fees.generate']({ id: add('fee_structures', { name: `${c} semester ${sem} ${Y}`, program_id: P[c], semester: sem, tuition, lab, library, exam, other, due_on: D(-20) }) }, sys);
      }
      const accounts = { ...sys, id: staff[3].user };
      for (const i of db.all<any>('SELECT i.*,b.name batch FROM invoices i JOIN students s ON s.id=i.student_id JOIN batches b ON b.id=s.batch_id')) {
        const r = i.batch.startsWith('DCA') ? 0 : rnd();
        const amt = r < 0.55 ? i.amount : r < 0.8 ? Math.round(i.amount / 2) : 0;
        if (amt) {
          actions['fees.pay']({ id: i.id, amount: amt, mode: pick(['UPI', 'Bank transfer', 'Cash', 'Card']), reference: 'DEMO' + i.id }, accounts);
          const d = D(-int(1, 130));
          db.run('UPDATE payments SET paid_on=? WHERE invoice_id=?', d, i.id);
          db.run("UPDATE vouchers SET date=? WHERE narration LIKE '%against '||?", d, i.invoice_no);
        }
        db.run('UPDATE vouchers SET date=? WHERE source=?', D(-135), i.invoice_no);
      }
      const merit = add('schemes', { name: 'Merit scholarship', sponsor: 'Institute', amount: 15000, criteria: 'CGPA of 8 or more', seats: 10, closes_on: D(40), status: 'Open' });
      const need = add('schemes', { name: 'Need-based support', sponsor: 'Alumni fund', amount: 20000, criteria: 'Family income below the published limit', seats: 5, closes_on: D(25), status: 'Open' });
      const owing = db.all<any>('SELECT student_id FROM invoices WHERE balance>0 LIMIT 5').map(r => r.student_id);
      owing.forEach((s, i) => {
        const id = add('awards', { scheme_id: i % 2 ? need : merit, student_id: s, reason: 'Demo application' });
        if (i < 2) actions['award.approve']({ id }, accounts);
      });
      const prev = new Date(Y, Number(T.slice(5, 7)) - 2, 15);
      const pm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
      actions['payroll.run']({ month: pm }, sys);
      for (const p of db.all<any>('SELECT id FROM payslips LIMIT 12')) actions['payslip.pay']({ id: p.id }, sys);

      const camp = add('campaigns', { name: 'Open day invitation', channel: 'Email', starts_on: D(-30), ends_on: D(10), budget: 40000, spent: 26500, status: 'Draft', message: 'Join our open day to meet the faculty and tour the labs.' });
      add('campaigns', { name: 'City education fair', channel: 'Education fair', starts_on: D(-60), ends_on: D(-58), budget: 75000, spent: 71000, status: 'Completed' });
      const prog = Object.values(P);
      const src = ['Website', 'Walk-in', 'Phone', 'Referral', 'Social media', 'Education fair', 'Campaign'];
      for (let i = 0; i < 36; i++) {
        const p = person();
        const source = pick(src);
        add('enquiries', { name: p.name, email: p.email, phone: `+91 96000 ${40000 + i}`, program_id: pick(prog), source, campaign_id: source === 'Campaign' ? camp : source === 'Education fair' ? camp + 1 : null, status: pick(['New', 'New', 'Contacted', 'Interested', 'Converted', 'Lost']), follow_up_on: D(int(-4, 14)), assigned_to_id: by('frontdesk') });
      }
      ['Submitted', 'Submitted', 'Submitted', 'Under review', 'Under review', 'Shortlisted', 'Shortlisted', 'Offered', 'Offered', 'Offered', 'Rejected', 'Submitted', 'Under review', 'Shortlisted', 'Admitted', 'Admitted', 'Admitted', 'Admitted'].forEach((status, i) => {
        const p = person();
        const user = i ? null : auth.createUser({ username: 'applicant@sarayu.example', name: p.name, role: 'applicant', password: DEMO_PASSWORD }).id;
        const id = add('applications', { ...p, email: i ? p.email : 'applicant@sarayu.example', phone: `+91 95000 ${50000 + i}`, dob: `${Y - 18}-05-1${i % 9}`, category: 'General', program_id: prog[i % 4], last_score: int(58, 96), entrance_score: int(40, 95), guardian_name: 'Demo guardian', user_id: user });
        db.update('applications', id, { status });
      });

      ['Bonafide', 'Character', 'Fee paid', 'Bonafide'].forEach((kind, i) => {
        const id = add('certificates', { student_id: st(i), kind, purpose: pick(['Bank loan', 'Passport', 'Internship']) });
        if (i < 2) actions['certificate.issue']({ id }, sys);
      });
      [
        ['Projector not working in A-102', 'Infrastructure', 'Normal', 'Open'],
        ['Hostel water supply in the morning', 'Hostel', 'High', 'In progress'],
        ['Marks not updated for quiz', 'Examination', 'Normal', 'Resolved'],
        ['Wrong late fee on invoice', 'Fees', 'Normal', 'Open'],
      ].forEach(([subject, category, priority, status], i) =>
        add('grievances', { subject, category, priority, status, details: 'Demo grievance raised by a student.', student_id: st(i * 3), assigned_to_id: by(i === 1 ? 'warden' : 'registrar'), resolution: status === 'Resolved' ? 'Marks corrected and republished.' : null }),
      );
      for (let i = 0; i < 6; i++) add('medical_profiles', { student_id: st(i), allergies: pick(['None known', 'Penicillin', 'Dust']), conditions: pick(['None', 'Asthma']), emergency_contact: 'Demo guardian', emergency_phone: '+91 97000 00000' });
      ['Fever', 'Sports injury', 'Headache', 'Allergy'].forEach((complaint, i) =>
        add('medical_visits', { student_id: st(i + 2), visited_on: D(-i * 3 - 1), complaint, diagnosis: 'Demo entry', treatment: 'Rest and fluids', doctor: 'Dr. Sana Qureshi', referred: 0 }),
      );
      const co = [['Nimbus Software', 'IT services'], ['Voltline Devices', 'Electronics'], ['Harbour Capital', 'Finance']].map(([name, industry]) =>
        add('companies', { name, industry, contact_person: 'Demo contact', contact_email: `hr@${name.split(' ')[0].toLowerCase()}.example` }),
      );
      const dr = (
        [
          ['Nimbus graduate hiring', co[0], 'Software engineer', 7.5, 12, 6],
          ['Voltline trainee drive', co[1], 'Hardware trainee', 5.2, 20, null],
          ['Harbour analyst drive', co[2], 'Business analyst', 8.4, -15, 7],
        ] as Array<[string, number, string, number, number, number | null]>
      ).map(([title, company_id, role, package_lpa, off, min_cgpa]) =>
        add('drives', { title, company_id, role, package_lpa, held_on: D(off), min_cgpa, status: off > 0 ? 'Open' : 'Completed' }),
      );
      for (let i = 5; i < 17; i++) {
        add('drive_applications', { drive_id: dr[i % 3], student_id: st(i), status: i % 3 === 2 ? pick(['Offered', 'Accepted', 'Not selected']) : pick(['Applied', 'Shortlisted']), offer_lpa: i % 3 === 2 ? 8.4 : null });
      }
      add('discipline_cases', { student_id: st(14), occurred_on: D(-9), severity: 'Minor', incident: 'Mobile phone used during a class test.', hearing_on: D(3), action_taken: 'None yet', status: 'Hearing scheduled' });
      add('discipline_cases', { student_id: st(20), occurred_on: D(-40), severity: 'Minor', incident: 'Library property damaged.', action_taken: 'Fine', fine: 500, status: 'Closed' });
      for (let i = 0; i < 10; i++) {
        const p = person();
        const id = add('alumni', { name: p.name, email: p.email, program_id: prog[i % 4], graduation_year: Y - int(1, 8), employer: pick(['Nimbus Software', 'Harbour Capital', 'Self-employed', 'Voltline Devices']), designation: pick(['Engineer', 'Manager', 'Analyst', 'Founder']), city: pick(['Pune', 'Bengaluru', 'Delhi', 'Kochi']), mentor: i % 2 });
        if (i < 3) add('contributions', { alumnus_id: id, received_on: D(-i * 20 - 5), amount: [25000, 10000, 50000][i], purpose: 'Scholarship fund', mode: 'Bank transfer' });
      }
      const el = add('elections', { title: `Student council ${Y}`, position: 'President', voting_on: T, description: 'One vote for each active student. The ballot is secret.' });
      [3, 9, 27].forEach((s, i) => add('candidates', { election_id: el, student_id: st(s), symbol: ['Lamp', 'Tree', 'Kite'][i], manifesto: ['Longer library hours', 'More clubs and sports time', 'Better internet in hostels'][i] }));
      actions['election.open']({ id: el }, sys);
      const sv = add('surveys', { title: 'Mid-semester course feedback', audience: 'Students', closes_on: D(20), anonymous: 1, status: 'Open', intro: 'Your answers are anonymous.' });
      const qs = [['How clear are the lectures?', 'Rating 1-5'], ['How useful are the labs?', 'Rating 1-5'], ['Would you recommend this course?', 'Yes / No'], ['What should we change?', 'Text']].map(([question, kind], i) =>
        add('survey_questions', { survey_id: sv, question, kind, position: i + 1 }),
      );
      S.filter(s => s.user)
        .slice(3, 17)
        .forEach((s, i) => {
          db.run('INSERT INTO survey_respondents VALUES(?,?)', sv, s.user);
          [int(2, 5), int(2, 5), rnd() < 0.8 ? 'Yes' : 'No', i % 3 ? '' : pick(['More worked examples', 'Shorter lab reports', 'Share slides earlier'])].forEach(
            (v, k) => v && db.run('INSERT INTO survey_answers VALUES(?,?,?,?,?)', crypto.randomUUID(), sv, qs[k], null, String(v)),
          );
        });

      add('leaves', { employee_id: rao, kind: 'Casual', from_date: D(5), to_date: D(6), reason: 'Family function' });
      add('leaves', { employee_id: menon, kind: 'Sick', from_date: D(1), to_date: D(3), reason: 'Medical' });
      (
        [
          ['Prepare accreditation file', rao, 'High', 'In progress', 5],
          ['Update lab manual', iyer, 'Normal', 'To do', 9],
          ['Collect drive confirmations', by('placement'), 'Urgent', 'To do', 2],
          ['Check fire extinguishers', by('warden'), 'High', 'To do', 4],
          ['Annual stock check', by('accounts'), 'Normal', 'Done', -3],
          ['Submit question papers', rao, 'Urgent', 'To do', 3],
        ] as Array<[string, number, string, string, number]>
      ).forEach(([title, assignee_id, priority, status, off]) => add('tasks', { title, assignee_id, priority, status, due_on: D(off) }));
      const cm = add('committees', { name: 'Anti-ragging committee', purpose: 'Prevention and response', chair_id: by('principal'), formed_on: D(-140), status: 'Active' });
      const cq = add('committees', { name: 'Internal quality cell', purpose: 'Academic quality', chair_id: rao, formed_on: D(-300), status: 'Active' });
      [[cm, { employee_id: by('warden'), role: 'Member' }], [cm, { student_id: st(3), role: 'Student representative' }], [cq, { employee_id: iyer, role: 'Secretary' }]].forEach(([committee_id, o]: any) =>
        add('committee_members', { committee_id, ...o }),
      );
      add('committee_meetings', { committee_id: cm, held_on: D(-20), agenda: 'Orientation plan', minutes: 'Posters and helpline agreed.', decisions: 'Weekly hostel rounds.', status: 'Held' });
      add('committee_meetings', { committee_id: cq, held_on: D(8), agenda: 'Review course outcomes', status: 'Scheduled' });

      const vn = add('vendors', { name: 'Demo Supplies Co.', contact_person: 'Demo contact', phone: '+91 94000 00000' });
      (
        [
          ['PAP-A4', 'A4 paper', 'Stationery', 'ream', 20, 260, 60],
          ['MRK-01', 'Whiteboard marker', 'Stationery', 'pc', 40, 22, 35],
          ['HDMI-2', 'HDMI cable', 'IT', 'pc', 5, 350, 12],
          ['BRD-UNO', 'Microcontroller board', 'Lab', 'pc', 10, 900, 30],
          ['FB-05', 'Football', 'Sports', 'pc', 4, 750, 3],
        ] as Array<[string, string, string, string, number, number, number]>
      ).forEach(([sku, name, category, unit, reorder_level, unit_cost, q]) => {
        const i = add('items', { sku, name, category, unit, reorder_level, unit_cost, location: 'Central store' });
        add('stock_moves', { date: D(-30), item_id: i, kind: 'Receipt', quantity: q, vendor_id: vn, reference: 'Opening order' });
        if (q > 10) add('stock_moves', { date: D(-6), item_id: i, kind: 'Issue', quantity: Math.round(q / 4), department_id: dep.CSE });
      });

      const bk = (
        [
          ['Introduction to Algorithms', 'Cormen et al.', 'Computing', 4],
          ['Database System Concepts', 'Silberschatz et al.', 'Computing', 3],
          ['Operating System Concepts', 'Silberschatz et al.', 'Computing', 3],
          ['Signals and Systems', 'Oppenheim & Willsky', 'Electronics', 3],
          ['Digital Design', 'Morris Mano', 'Electronics', 2],
          ['Principles of Management', 'Koontz & Weihrich', 'Management', 4],
          ['Statistics for Business', 'Levin & Rubin', 'Management', 2],
          ['The C Programming Language', 'Kernighan & Ritchie', 'Computing', 5],
          ['Higher Engineering Mathematics', 'B. S. Grewal', 'Mathematics', 6],
          ['Wings of Fire', 'A. P. J. Abdul Kalam', 'Biography', 2],
        ] as Array<[string, string, string, number]>
      ).map(([title, author, subject, copies], i) => add('books', { accession_no: `ACC-${1001 + i}`, title, author, subject, copies, shelf: `${subject[0]}-${i + 1}` }));
      [[0, 0], [1, 1], [2, 4], [3, 25], [4, 27], [5, 41], [7, 6], [8, 9]].forEach(([b, s], i) => {
        const id = add('loans', { book_id: bk[b], student_id: st(s) });
        if (i % 3 === 0) db.update('loans', id, { issued_on: D(-20), due_on: D(-6) });
      });
      const hw = add('hostels', { name: 'Kaveri Hostel', kind: 'Women', warden_id: by('warden') });
      const hm = add('hostels', { name: 'Narmada Hostel', kind: 'Men', warden_id: by('warden') });
      const hr: Record<string, number[]> = {};
      for (const [ht, k] of [[hw, 'Female'], [hm, 'Male']] as Array<[number, string]>) {
        hr[k] = [1, 2, 3, 4, 5, 6, 7, 8].map(n =>
          add('hostel_rooms', { hostel_id: ht, number: `${n < 5 ? 1 : 2}0${n < 5 ? n : n - 4}`, beds: n % 3 ? 2 : 3, floor: n < 5 ? 1 : 2, monthly_rent: 5500, status: n === 8 ? 'Under maintenance' : 'Available' }),
        );
      }
      S.filter((_s, i) => i % 3 === 0 && _s.c !== 'DCA').forEach(s => {
        for (const r of hr[s.gender]) {
          try {
            add('hostel_allocations', { student_id: s.id, room_id: r, from_date: D(-140) });
            break;
          } catch (e: any) {
            if (!e.status) throw e;
          }
        }
      });
      const vh = [['DEMO-BUS-01', 'Bus', 42], ['DEMO-VAN-02', 'Van', 12]].map(([reg_no, kind, seats]) =>
        add('vehicles', { reg_no, kind, seats, driver: 'Demo driver', driver_phone: '+91 93000 00000', insurance_until: D(120), fitness_until: D(45), status: 'Running' }),
      );
      const rt = [
        add('routes', { name: 'North route', vehicle_id: vh[0], stops: 'City centre, Lake Road, Old Market, Campus', starts_at: '07:45', fare: 1800 }),
        add('routes', { name: 'East route', vehicle_id: vh[1], stops: 'Railway station, Hill View, Campus', starts_at: '08:00', fare: 1500 }),
      ];
      S.filter((_s, i) => i % 3 === 1).slice(0, 14).forEach((s, i) => add('transport_allocations', { student_id: s.id, route_id: rt[i % 4 ? 0 : 1], stop: i % 4 ? 'Lake Road' : 'Hill View', from_date: D(-140) }));
      add('visitors', { name: 'Demo parent', phone: '+91 92000 00000', purpose: 'Fee query', meeting_id: by('accounts') });
      add('visitors', { name: 'Demo vendor', phone: '+91 92000 00001', purpose: 'Delivery', meeting_id: null });
      add('desk_log', { date: T, kind: 'Post received', party: 'Demo Technical University', subject: 'Affiliation letter', for_id: by('registrar'), status: 'Open' });
      [['Weekend at home', 'Requested'], ['Medical appointment', 'Approved'], ['Family function', 'Returned']].forEach(([reason, status], i) => {
        const id = add('gate_passes', { student_id: st(i * 3), reason, leave_on: D(i ? -i : 1), leave_time: '16:00', return_by: D(i ? 1 - i : 3) });
        db.update('gate_passes', id, { status });
      });
      const ev = (
        [
          ['Tech fest', 'Cultural', 14, 6, 300, 'Open for registration'],
          ['Research writing workshop', 'Workshop', 7, 5, 60, 'Open for registration'],
          ['Inter-college cricket', 'Sports', -12, null, 200, 'Completed'],
        ] as Array<[string, string, number, number | null, number, string]>
      ).map(([title, kind, off, r, capacity, status]) =>
        add('events', { title, kind, starts_on: D(off), start_time: '10:00', room_id: r === null ? null : rooms[r], organiser_id: iyer, capacity, budget: 50000, status }),
      );
      for (let i = 1; i < 22; i++) add('event_registrations', { event_id: ev[i % 3], student_id: st(i), attended: i % 3 === 2 ? 1 : 0 });
      (
        [
          ['Semester break', 'Holiday', 25, 32, 'Everyone'],
          ['End-term examinations', 'Exam', 18, 24, 'Everyone'],
          ['Fee deadline', 'Deadline', 10, 10, 'Students'],
          ['Staff council', 'Meeting', 4, 4, 'Staff'],
          ["Founders' day", 'Holiday', 2, 2, 'Everyone'],
          ['Mid-term review', 'Term', -6, -4, 'Everyone'],
        ] as Array<[string, string, number, number, string]>
      ).forEach(([title, kind, a, b, audience]) => add('calendar_entries', { title, kind, starts_on: D(a), ends_on: D(b), audience }));
      actions['message.send']({ title: 'Welcome to Vidyenzo', body: 'Your timetable, results, fees and requests are now in one place.', audience: 'Everyone', channel: 'App' }, { ...sys, username: 'system' });
    });

    return DEMO_PASSWORD;
  }
}
