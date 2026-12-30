import type { EntityActionDef, EntityDef, FieldDef, FieldType, ModuleDef, SelfRuleDef } from './types';

/*
 * Vidyenzo data model: the single source of truth for modules, tables, forms and access.
 *
 * Field shorthand:  name flags : type(args) = Label
 *   flags  *  required     !  unique     ~  read-only (set by the server)     ^  hidden from generic API
 *   types  text long num money date time bool email phone select(a|b) ref(entity) file
 *
 * `self` gives people WITHOUT module permission access to their own rows:
 *   where   SQL filter; :sid :eid :uid :bid are the user's student / employee / user / batch ids
 *   create  fields they may fill in when creating (ownership is forced by `own`)
 *   edit    fields they may change
 */

export const GROUPS: string[] = [
  'Overview',
  'Admissions',
  'Academics',
  'Student life',
  'People',
  'Finance',
  'Campus',
  'Administration',
  'Portals & apps',
];

const RAW_MODULES: Array<[string, string, string, string, Array<[string, string, number]>?]> = [
  // Column 1 of the module sheet
  ['setup', 'Institute Setup', 'Administration', 'Campuses, departments, academic years, rooms and system settings', [['settings', 'Settings', 2]]],
  ['calendar', 'Calendar Management', 'Academics', 'Terms, holidays, exams and deadlines in one calendar', [['month', 'Month view', 0]]],
  ['enquiries', 'Enquiries Management', 'Admissions', 'Capture leads, plan follow-ups and convert them to applications'],
  ['admission', 'Admission Management', 'Admissions', 'Review, shortlist, offer and admit applicants', [['pipeline', 'Pipeline', 1]]],
  ['students', 'Student Information Management', 'Student life', 'The master record of every student'],
  ['timetable', 'Time Table Management', 'Academics', 'Weekly schedule with batch, faculty and room clash detection', [['grid', 'Week grid', 0]]],
  ['attendance', 'Attendance Management', 'Academics', 'Mark class attendance and find shortages', [['sheet', 'Mark attendance', 2], ['summary', 'Shortage report', 1]]],
  ['fees', 'Fees Management', 'Finance', 'Fee structures, invoicing, collection and receipts'],
  ['assignments', 'Assignment Management', 'Academics', 'Set work, collect submissions and grade them'],
  ['exams', 'Examinations & Mark-sheet Management', 'Academics', 'Schedule exams, enter marks, publish results and print mark-sheets', [['marks', 'Enter marks', 2], ['marksheet', 'Mark-sheets', 0]]],
  ['completion', 'Completion Management', 'Academics', 'Clearance checks and graduation', [['clearance', 'Clearance check', 1]]],
  ['employees', 'Employee Management', 'People', 'Teaching and non-teaching staff records'],
  // Column 2
  ['users', 'User & Roles Management', 'Administration', 'Logins, role permissions and the audit trail', [['roles', 'Role permissions', 2]]],
  ['messaging', 'Messaging & Notifications', 'Administration', 'Notices to any audience by app, email or SMS', [['inbox', 'Inbox', 0], ['compose', 'Compose', 2]]],
  ['certificates', 'Certificates & Document Management', 'Student life', 'Issue verifiable certificates and hold student documents'],
  ['studentportal', 'Student Portal', 'Portals & apps', 'Everything a student needs, on one page', [['student', 'Student portal', 0]]],
  ['facultyportal', 'Faculty Portal', 'Portals & apps', 'Classes, marking and tasks for teaching staff', [['faculty', 'Faculty portal', 0]]],
  ['applicantportal', 'Applicant Portal', 'Portals & apps', 'Online application form and status tracking', [['applicant', 'Applicant portal', 0]]],
  ['library', 'Library Management (Koha)', 'Campus', 'Catalogue, circulation, fines and Koha integration', [['koha', 'Koha catalogue', 1]]],
  ['programs', 'Program Management', 'Academics', 'Degree programs and student batches'],
  ['courses', 'Course Management', 'Academics', 'Courses, credits and teaching assignments'],
  ['files', 'File Management', 'Administration', 'Shared and private files', [['upload', 'Upload a file', 0]]],
  ['studentapp', 'Student Mobile App', 'Portals & apps', 'Installable phone app for students', [['studentapp', 'Student app', 1]]],
  ['facultyapp', 'Faculty Mobile App', 'Portals & apps', 'Installable phone app for faculty', [['facultyapp', 'Faculty app', 1]]],
  // Column 3
  ['grievance', 'Grievance Management', 'Student life', 'Raise, assign and resolve grievances'],
  ['medical', 'Medical Care Management', 'Student life', 'Health profiles and clinic visits'],
  ['placement', 'Placement Management', 'Student life', 'Companies, drives, applications and offers'],
  ['discipline', 'Disciplinary Management', 'Student life', 'Incidents, hearings and actions'],
  ['transport', 'Transport Management', 'Campus', 'Routes, vehicles and seat allocation'],
  ['tasks', 'Task Management', 'People', 'Assign work and track it to done', [['board', 'Board', 0]]],
  ['hostel', 'Hostel Management', 'Campus', 'Hostels, rooms, beds and allocation', [['occupancy', 'Occupancy', 1]]],
  ['committee', 'Committee Management', 'People', 'Committees, members, meetings and minutes'],
  ['inventory', 'Inventory Management', 'Finance', 'Stock items, vendors, receipts and issues'],
  ['hr', 'Human Resource Management', 'People', 'Leave approvals and monthly payroll', [['payroll', 'Run payroll', 2]]],
  ['frontdesk', 'Front Desk Management', 'Campus', 'Visitors, calls and post at reception'],
  // Column 4
  ['events', 'Event Management', 'Campus', 'Plan events and take registrations'],
  ['accounting', 'Integration with Accounting', 'Finance', 'Automatic ledger postings, trial balance and Tally export', [['trial', 'Trial balance & export', 1]]],
  ['obe', 'Outcome-Based Education Management', 'Academics', 'Course and program outcomes, mapping and attainment', [['attainment', 'Attainment', 1]]],
  ['scholarship', 'Scholarship Management', 'Student life', 'Schemes, applications and fee credits'],
  ['gate', 'Security Gate Management', 'Campus', 'Student gate passes and movement log'],
  ['campaigns', 'Campaign Management', 'Admissions', 'Outreach to enquiries, with cost per lead'],
  ['analytics', 'Analytics Module', 'Overview', 'Trends across admissions, academics and finance', [['charts', 'Analytics', 1]]],
  ['alumni', 'Alumni Management', 'Student life', 'Alumni network and contributions'],
  ['elections', 'Elections Management', 'Student life', 'Secret-ballot student elections', [['ballot', 'Vote & results', 0]]],
  ['survey', 'Survey and Feedback Management', 'Student life', 'Anonymous surveys and feedback', [['respond', 'Respond', 0], ['results', 'Results', 1]]],
];

export const MODULES: ModuleDef[] = RAW_MODULES.map(([id, name, group, desc, views], i) => ({
  id,
  n: i + 1,
  name,
  group,
  desc,
  views: (views || []).map(([vid, label, level]) => ({ id: vid, label, level })),
}));

interface RawSelfRule {
  where: string;
  own?: string;
  create?: string;
  edit?: string;
  editWhen?: Record<string, Array<string | number>>;
}

interface RawAction {
  name?: string;
  label: string;
  level?: number;
  module?: string;
  when?: Record<string, Array<string | number | null>>;
  form?: string;
  confirm?: string;
  print?: string;
  download?: 1;
  self?: 1;
}

interface RawEntityExtra {
  self?: Record<string, RawSelfRule>;
  actions?: RawAction[];
  pub?: 1;
  locked?: 1;
  noCreate?: 1;
  noEdit?: 1;
  noDelete?: 1;
  courseScoped?: 1;
  sort?: string;
  desc?: 1;
  uniq?: string;
  filter?: string;
  ownerEdit?: string;
}

const own = (extra: Partial<RawSelfRule> = {}): Record<string, RawSelfRule> => ({
  student: { where: 't.student_id=:sid', own: 'student_id', ...extra },
});
const PUB: Record<string, RawSelfRule> = { any: { where: '1=1' } };

const E: Record<string, [string, string, string, string, RawEntityExtra?]> = {
  /* ---------- Setup ---------- */
  campuses: ['setup', 'Campuses', 'name', 'code*! name*! city state phone:phone email:email affiliation address:long'],
  departments: ['setup', 'Departments', 'name', 'code*! name*! campus_id:ref(campuses) head_id:ref(employees)=Head status:select(Active|Inactive)', { pub: 1 }],
  academic_years: ['setup', 'Academic years', 'name', 'name*! starts_on*:date ends_on*:date status:select(Current|Upcoming|Closed)', { pub: 1 }],
  rooms: ['setup', 'Rooms', 'name', 'name*! building kind:select(Classroom|Lab|Seminar hall|Auditorium|Office) capacity:num status:select(Available|Under maintenance)', { pub: 1 }],

  calendar_entries: ['calendar', 'Entries', 'title', 'title* kind:select(Holiday|Exam|Term|Deadline|Meeting|Activity) starts_on*:date ends_on:date audience:select(Everyone|Students|Staff) notes:long',
    { self: { student: { where: "t.audience in ('Everyone','Students')" }, employee: { where: "t.audience in ('Everyone','Staff')" } }, sort: 'starts_on' }],

  /* ---------- Admissions ---------- */
  enquiries: ['enquiries', 'Enquiries', 'name', 'name* phone*:phone email:email program_id:ref(programs) source:select(Website|Walk-in|Phone|Referral|Social media|Education fair|Campaign) campaign_id:ref(campaigns) status:select(New|Contacted|Interested|Converted|Lost) follow_up_on:date assigned_to_id:ref(employees)=Counsellor notes:long',
    { actions: [{ name: 'enquiry.convert', label: 'Convert to application', when: { status: ['New', 'Contacted', 'Interested'] } }] }],
  campaigns: ['campaigns', 'Campaigns', 'name', 'name*! channel:select(Email|SMS|Social media|Newspaper|Education fair) starts_on:date ends_on:date budget:money spent:money status:select(Draft|Running|Completed) sent~:num=Messages_sent message:long',
    { actions: [{ name: 'campaign.launch', label: 'Send to open enquiries', when: { status: ['Draft', 'Running'], channel: ['Email', 'SMS'] }, confirm: 'Queue this campaign message for every open enquiry?' }, { name: 'campaign.report', label: 'Report', level: 1 }] }],
  applications: ['admission', 'Applications', "app_no||' · '||name", 'app_no~! name* email*:email phone*:phone dob:date=Date_of_birth gender:select(Female|Male|Other|Prefer not to say) category:select(General|OBC|SC|ST|EWS) program_id*:ref(programs) last_score:num=Previous_score_(%) entrance_score:num guardian_name address:long document_id:file=Mark-sheet status~:select(Submitted|Under review|Shortlisted|Offered|Admitted|Rejected) remarks:long enquiry_id~:ref(enquiries) user_id^:num',
    { self: { applicant: { where: 't.user_id=:uid', edit: 'phone dob gender guardian_name address last_score document_id', editWhen: { status: ['Submitted'] } } },
      actions: [
        { name: 'application.move', label: 'Change stage', when: { status: ['Submitted', 'Under review', 'Shortlisted', 'Offered'] }, form: 'stage*:select(Under review|Shortlisted|Offered|Rejected) remarks:long' },
        { name: 'application.admit', label: 'Admit', when: { status: ['Offered'] }, form: 'batch_id*:ref(batches)' }] }],

  /* ---------- Students ---------- */
  students: ['students', 'Students', "roll_no||' · '||name", 'roll_no~! name* email*!:email phone:phone batch_id*:ref(batches) dob:date=Date_of_birth gender:select(Female|Male|Other|Prefer not to say) category:select(General|OBC|SC|ST|EWS) blood_group:select(Unknown|A+|A-|B+|B-|AB+|AB-|O+|O-) guardian_name guardian_phone:phone address:long admitted_on:date status:select(Active|On leave|Graduated|Withdrawn)',
    { self: { student: { where: 't.id=:sid', edit: 'phone guardian_phone address' } },
      actions: [{ name: 'student.login', label: 'Create login', level: 2, module: 'users', when: { status: ['Active'] } }, { print: 'idcard', label: 'ID card' }, { print: 'marksheet', label: 'Mark-sheet', module: 'exams' }] }],

  /* ---------- Academics ---------- */
  programs: ['programs', 'Programs', "code||' · '||name", 'code*! name*! department_id*:ref(departments) level:select(Undergraduate|Postgraduate|Diploma|Doctoral) semesters*:num credits_required*:num seats:num status:select(Active|Closed) description:long', { self: PUB, pub: 1 }],
  batches: ['programs', 'Batches', 'name', 'name*! program_id*:ref(programs) academic_year_id:ref(academic_years) semester*:num section mentor_id:ref(employees) capacity:num status:select(Active|Completed)',
    { pub: 1, actions: [{ name: 'batch.promote', label: 'Promote semester', when: { status: ['Active'] }, confirm: 'Move this whole batch to the next semester?' }] }],
  courses: ['courses', 'Courses', "code||' · '||name", 'code*! name* program_id*:ref(programs) semester*:num credits*:num kind:select(Theory|Lab|Elective|Project) faculty_id:ref(employees)=Faculty syllabus:long', { self: PUB, pub: 1 }],
  timetable_slots: ['timetable', 'Slots', "day||' '||start_time", 'batch_id*:ref(batches) course_id*:ref(courses) faculty_id*:ref(employees)=Faculty room_id*:ref(rooms) day*:select(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) start_time*:time end_time*:time',
    { self: { student: { where: 't.batch_id=:bid' }, employee: { where: 't.faculty_id=:eid' } } }],
  attendance: ['attendance', 'Records', "date||' '||status", 'date:date course_id:ref(courses) student_id:ref(students) status:select(Present|Absent|Late|Excused)', { locked: 1, self: own(), sort: 'date', desc: 1, uniq: 'course_id,student_id,date' }],
  assignments: ['assignments', 'Assignments', 'title', 'title* course_id*:ref(courses) due_on*:date max_marks*:num file_id:file=Attachment instructions:long', { courseScoped: 1, self: { student: { where: 't.course_id in (select c.id from courses c join batches b on b.program_id=c.program_id and b.semester=c.semester where b.id=:bid)' } } }],
  submissions: ['assignments', 'Submissions', "'Submission '||id", 'assignment_id*:ref(assignments) student_id*:ref(students) answer:long file_id:file=Attachment submitted_on~:date marks~:num feedback~:long status~:select(Submitted|Late|Graded)',
    { noCreate: 1, noEdit: 1, uniq: 'assignment_id,student_id', self: own({ create: 'assignment_id answer file_id' }), actions: [{ name: 'submission.grade', label: 'Grade', form: 'marks*:num feedback:long' }] }],
  exams: ['exams', 'Exams', 'name', 'name* course_id*:ref(courses) kind:select(Internal|Mid-term|End-term|Practical|Quiz) held_on*:date start_time:time room_id:ref(rooms) max_marks*:num weight*:num=Weight_(%) published~:bool',
    { courseScoped: 1, self: { student: { where: 't.course_id in (select c.id from courses c join batches b on b.program_id=c.program_id where b.id=:bid)' } }, sort: 'held_on', desc: 1,
      actions: [{ name: 'exam.publish', label: 'Publish result', when: { published: [0] }, confirm: 'Publish these marks to students? They can no longer be edited after this.' }] }],
  marks: ['exams', 'Marks', "'Marks '||id", 'exam_id:ref(exams) student_id:ref(students) marks:num absent:bool', { locked: 1, uniq: 'exam_id,student_id', self: { student: { where: 't.student_id=:sid and exists(select 1 from exams x where x.id=t.exam_id and x.published=1)' } } }],
  completions: ['completion', 'Completed students', "'Completion '||id", 'student_id!:ref(students) completed_on:date cgpa:num credits:num remarks:long', { locked: 1, self: own() }],
  outcomes: ['obe', 'Outcomes', "code||' · '||statement", 'kind*:select(CO|PO|PSO) code* statement* course_id:ref(courses) program_id:ref(programs)'],
  outcome_map: ['obe', 'CO–PO mapping', "'Map '||id", 'co_id*:ref(outcomes)=Course_outcome po_id*:ref(outcomes)=Program_outcome strength*:select(1|2|3)', { uniq: 'co_id,po_id' }],
  exam_outcomes: ['obe', 'Exam–CO links', "'Link '||id", 'exam_id*:ref(exams) co_id*:ref(outcomes)=Course_outcome', { uniq: 'exam_id,co_id' }],

  /* ---------- Student life ---------- */
  certificates: ['certificates', 'Certificates', "coalesce(serial,'Request '||id)", 'serial~! student_id*:ref(students) kind*:select(Bonafide|Character|Transfer|Course completion|Fee paid|Provisional degree) purpose status~:select(Requested|Issued|Rejected) issued_on~:date verify_code~=Verification_code',
    { noDelete: 1, self: own({ create: 'kind purpose' }), actions: [{ name: 'certificate.issue', label: 'Issue', when: { status: ['Requested'] } }, { name: 'certificate.reject', label: 'Reject', when: { status: ['Requested'] } }, { print: 'certificate', label: 'Print', when: { status: ['Issued'] }, self: 1 }] }],
  student_documents: ['certificates', 'Student documents', 'title', 'student_id*:ref(students) title* kind:select(Identity proof|Mark-sheet|Transfer certificate|Photograph|Medical|Other) file_id*:file status~:select(Pending|Verified|Rejected)',
    { self: own({ create: 'title kind file_id' }), actions: [{ name: 'document.verify', label: 'Verify', when: { status: ['Pending'] }, form: 'result*:select(Verified|Rejected)' }] }],
  grievances: ['grievance', 'Grievances', 'subject', 'subject* category:select(Academic|Examination|Fees|Hostel|Harassment|Infrastructure|Other) details*:long student_id~:ref(students) employee_id~:ref(employees)=Staff_member priority:select(Normal|High|Urgent) assigned_to_id:ref(employees)=Assigned_to status:select(Open|In progress|Resolved|Closed) resolution:long',
    { self: { ...own({ create: 'subject category details' }), employee: { where: '(t.employee_id=:eid or t.assigned_to_id=:eid)', own: 'employee_id', create: 'subject category details' } } }],
  medical_profiles: ['medical', 'Health profiles', "'Profile '||id", 'student_id*!:ref(students) allergies conditions medication insurance_no emergency_contact emergency_phone:phone', { self: own() }],
  medical_visits: ['medical', 'Clinic visits', "'Visit '||id", 'student_id*:ref(students) visited_on*:date complaint* diagnosis treatment:long doctor referred:bool=Referred_to_hospital follow_up_on:date', { self: own(), sort: 'visited_on', desc: 1 }],
  companies: ['placement', 'Companies', 'name', 'name*! industry website contact_person contact_email:email contact_phone:phone', { pub: 1 }],
  drives: ['placement', 'Drives', 'title', 'title* company_id*:ref(companies) role* package_lpa:num=Package_(LPA) held_on*:date min_cgpa:num=Minimum_CGPA eligibility:long status:select(Open|Closed|Completed)', { self: { student: { where: '1=1' } } }],
  drive_applications: ['placement', 'Drive applications', "'Application '||id", 'drive_id*:ref(drives) student_id*:ref(students) status:select(Applied|Shortlisted|Interviewed|Offered|Accepted|Not selected) offer_lpa:num=Offer_(LPA)', { uniq: 'drive_id,student_id', self: own({ create: 'drive_id' }) }],
  discipline_cases: ['discipline', 'Cases', "'Case '||id", 'student_id*:ref(students) occurred_on*:date severity:select(Minor|Major|Severe) incident*:long hearing_on:date action_taken:select(None yet|Warning|Fine|Suspension|Expulsion|Dismissed) fine:money status:select(Open|Hearing scheduled|Closed)', { self: own() }],
  schemes: ['scholarship', 'Schemes', 'name', 'name*! sponsor amount*:money criteria:long seats:num closes_on:date status:select(Open|Closed)', { self: { student: { where: '1=1' } } }],
  awards: ['scholarship', 'Applications & awards', "'Award '||id", 'scheme_id*:ref(schemes) student_id*:ref(students) reason:long amount~:money invoice_id~:ref(invoices)=Credited_to status~:select(Applied|Approved|Rejected)',
    { uniq: 'scheme_id,student_id', noEdit: 1, noDelete: 1, self: own({ create: 'scheme_id reason' }), actions: [{ name: 'award.approve', label: 'Approve & credit', when: { status: ['Applied'] }, confirm: 'Approve this award and credit it to the oldest unpaid invoice?' }, { name: 'award.reject', label: 'Reject', when: { status: ['Applied'] } }] }],
  alumni: ['alumni', 'Alumni', 'name', 'name* student_id~!:ref(students) email:email phone:phone program_id:ref(programs) graduation_year*:num employer designation city linkedin mentor:bool=Willing_to_mentor'],
  contributions: ['alumni', 'Contributions', "'Contribution '||id", 'alumnus_id*:ref(alumni) received_on*:date amount*:money purpose mode:select(Bank transfer|UPI|Cheque|Cash)', { noEdit: 1, noDelete: 1 }],
  elections: ['elections', 'Elections', 'title', 'title* position* voting_on*:date description:long status~:select(Draft|Open|Closed) turnout~:num=Votes_cast',
    { self: { student: { where: "t.status<>'Draft'" } }, actions: [{ name: 'election.open', label: 'Open voting', when: { status: ['Draft'] }, confirm: 'Open voting? Candidates cannot be changed afterwards.' }, { name: 'election.close', label: 'Close & publish', when: { status: ['Open'] }, confirm: 'Close voting and publish the result?' }] }],
  candidates: ['elections', 'Candidates', "'Candidate '||id", 'election_id*:ref(elections) student_id*:ref(students) symbol manifesto:long votes^:num', { uniq: 'election_id,student_id' }],
  surveys: ['survey', 'Surveys', 'title', 'title* audience:select(Students|Staff|Everyone) closes_on:date anonymous:bool status:select(Draft|Open|Closed) intro:long'],
  survey_questions: ['survey', 'Questions', 'question', 'survey_id*:ref(surveys) question* kind:select(Rating 1-5|Yes / No|Text) position:num'],

  /* ---------- People ---------- */
  employees: ['employees', 'Employees', "name||' ('||emp_no||')'", 'emp_no~! name* email*!:email phone:phone department_id:ref(departments) designation* kind:select(Teaching|Non-teaching|Contract) joined_on:date qualification basic_pay:money allowances:money deductions:money bank_account=Bank_account_(last_4_digits) status:select(Active|On leave|Left)',
    { pub: 1, self: { employee: { where: 't.id=:eid', edit: 'phone qualification' } }, actions: [{ name: 'employee.login', label: 'Create login', level: 2, module: 'users', when: { status: ['Active'] }, form: 'role*:role' }] }],
  leaves: ['hr', 'Leave requests', "kind||' leave'", 'employee_id*:ref(employees) kind:select(Casual|Sick|Earned|Maternity / paternity|Unpaid) from_date*:date to_date*:date days~:num reason:long status~:select(Pending|Approved|Rejected)',
    { self: { employee: { where: 't.employee_id=:eid', own: 'employee_id', create: 'kind from_date to_date reason' } }, actions: [{ name: 'leave.decide', label: 'Decide', when: { status: ['Pending'] }, form: 'decision*:select(Approved|Rejected)' }] }],
  payslips: ['hr', 'Payslips', 'month', 'month employee_id:ref(employees) basic:money allowances:money deductions:money unpaid_days:num net:money status:select(Generated|Paid) paid_on:date',
    { locked: 1, uniq: 'employee_id,month', self: { employee: { where: 't.employee_id=:eid' } }, actions: [{ name: 'payslip.pay', label: 'Mark paid', when: { status: ['Generated'] } }, { print: 'payslip', label: 'Print', self: 1 }] }],
  tasks: ['tasks', 'All tasks', 'title', 'title* assignee_id*:ref(employees) due_on:date priority:select(Normal|High|Urgent) status:select(To do|In progress|Done) details:long',
    { self: { employee: { where: 't.assignee_id=:eid', own: 'assignee_id', create: 'title due_on priority details', edit: 'status' } } }],
  committees: ['committee', 'Committees', 'name', 'name*! purpose chair_id:ref(employees) formed_on:date status:select(Active|Dissolved)', { self: { employee: { where: '1=1' } } }],
  committee_members: ['committee', 'Members', "'Member '||id", 'committee_id*:ref(committees) employee_id:ref(employees)=Staff_member student_id:ref(students) role:select(Member|Secretary|Student representative|External)'],
  committee_meetings: ['committee', 'Meetings', 'agenda', 'committee_id*:ref(committees) held_on*:date agenda* minutes:long decisions:long status:select(Scheduled|Held|Cancelled)'],

  /* ---------- Finance ---------- */
  fee_structures: ['fees', 'Fee structures', 'name', 'name*! program_id*:ref(programs) semester*:num tuition*:money lab:money library:money exam:money other:money total~:money due_on*:date',
    { actions: [{ name: 'fees.generate', label: 'Generate invoices', confirm: 'Create an invoice for every active student in this program and semester who does not have one yet?' }] }],
  invoices: ['fees', 'Invoices', 'invoice_no', 'invoice_no~! student_id~:ref(students) fee_structure_id~:ref(fee_structures) amount~:money discount~:money=Scholarship paid~:money balance~:money due_on~:date status~:select(Unpaid|Part paid|Paid)',
    { locked: 1, self: own(), actions: [{ name: 'fees.pay', label: 'Collect', when: { status: ['Unpaid', 'Part paid'] }, form: 'amount*:money mode*:select(Cash|UPI|Card|Bank transfer|Cheque) reference' }] }],
  payments: ['fees', 'Receipts', 'receipt_no', 'receipt_no~! invoice_id~:ref(invoices) student_id~:ref(students) paid_on~:date amount~:money mode~ reference~ reversed~:bool',
    { locked: 1, self: own(), actions: [{ print: 'receipt', label: 'Print', self: 1 }, { name: 'fees.reverse', label: 'Reverse', when: { reversed: [0] }, form: 'reason*' }] }],
  ledgers: ['accounting', 'Ledgers', 'name', 'name*! kind*:select(Asset|Liability|Income|Expense) tally_group=Tally_group', { noDelete: 1 }],
  vouchers: ['accounting', 'Vouchers', 'voucher_no', 'voucher_no~! date*:date kind:select(Journal|Receipt|Payment|Contra) debit_id*:ref(ledgers)=Debit credit_id*:ref(ledgers)=Credit amount*:money narration source~', { noEdit: 1, noDelete: 1 }],
  vendors: ['inventory', 'Vendors', 'name', 'name*! gstin=GSTIN contact_person phone:phone email:email address:long'],
  items: ['inventory', 'Stock items', 'name', 'sku*! name* category:select(Stationery|Lab|IT|Furniture|Sports|Cleaning|Other) unit quantity~:num reorder_level:num unit_cost:money location'],
  stock_moves: ['inventory', 'Stock movements', "kind||' '||quantity", 'date*:date item_id*:ref(items) kind*:select(Receipt|Issue|Write-off) quantity*:num vendor_id:ref(vendors) department_id:ref(departments)=Issued_to reference', { noEdit: 1, noDelete: 1 }],

  /* ---------- Campus ---------- */
  books: ['library', 'Catalogue', 'title', 'accession_no*! title* author* isbn publisher subject copies*:num available~:num shelf koha_id~:num', { self: PUB }],
  loans: ['library', 'Circulation', "'Loan '||id", 'book_id*:ref(books) student_id*:ref(students) issued_on~:date due_on~:date returned_on~:date fine~:money status~:select(Issued|Returned)',
    { noEdit: 1, noDelete: 1, self: own(), actions: [{ name: 'library.return', label: 'Return', when: { status: ['Issued'] } }, { name: 'library.renew', label: 'Renew', when: { status: ['Issued'] } }] }],
  hostels: ['hostel', 'Hostels', 'name', 'name*! kind:select(Women|Men|Mixed) warden_id:ref(employees) address'],
  hostel_rooms: ['hostel', 'Rooms', "'Room '||number", 'hostel_id*:ref(hostels) number* beds*:num floor:num monthly_rent:money status:select(Available|Under maintenance)', { uniq: 'hostel_id,number' }],
  hostel_allocations: ['hostel', 'Allocations', "'Allocation '||id", 'student_id*:ref(students) room_id*:ref(hostel_rooms) from_date*:date to_date~:date status~:select(Active|Vacated)',
    { noEdit: 1, self: own(), actions: [{ name: 'hostel.vacate', label: 'Vacate', when: { status: ['Active'] }, confirm: 'Mark this bed as vacated today?' }] }],
  vehicles: ['transport', 'Vehicles', 'reg_no', 'reg_no*!=Registration_no kind:select(Bus|Mini bus|Van) seats*:num driver driver_phone:phone insurance_until:date fitness_until:date status:select(Running|In service|Retired)'],
  routes: ['transport', 'Routes', 'name', 'name*! vehicle_id:ref(vehicles) stops*:long starts_at:time fare:money=Monthly_fare', { self: { student: { where: '1=1' } } }],
  transport_allocations: ['transport', 'Seat allocations', "'Seat '||id", 'student_id*!:ref(students) route_id*:ref(routes) stop* from_date*:date', { self: own() }],
  visitors: ['frontdesk', 'Visitors', 'name', 'name* phone*:phone purpose* meeting_id:ref(employees)=To_meet badge_no in_at~ out_at~', { actions: [{ name: 'visitor.out', label: 'Check out', when: { out_at: [null] } }] }],
  desk_log: ['frontdesk', 'Calls & post', 'subject', 'date*:date kind*:select(Incoming call|Outgoing call|Post received|Post sent|Courier) party* subject* for_id:ref(employees)=For status:select(Open|Done) notes:long'],
  gate_passes: ['gate', 'Gate passes', "'Pass '||id", 'student_id*:ref(students) reason* leave_on*:date leave_time*:time return_by*:date status~:select(Requested|Approved|Rejected|Out|Returned) out_at~ in_at~',
    { noEdit: 1, noDelete: 1, self: own({ create: 'reason leave_on leave_time return_by' }), actions: [{ name: 'gate.decide', label: 'Decide', when: { status: ['Requested'] }, form: 'decision*:select(Approved|Rejected)' }, { name: 'gate.out', label: 'Mark out', when: { status: ['Approved'] } }, { name: 'gate.in', label: 'Mark in', when: { status: ['Out'] } }] }],
  events: ['events', 'Events', 'title', 'title* kind:select(Academic|Cultural|Sports|Workshop|Seminar) starts_on*:date start_time:time room_id:ref(rooms)=Venue organiser_id:ref(employees) capacity:num budget:money status:select(Planned|Open for registration|Completed|Cancelled) description:long', { self: PUB }],
  event_registrations: ['events', 'Registrations', "'Registration '||id", 'event_id*:ref(events) student_id*:ref(students) attended:bool', { uniq: 'event_id,student_id', self: own({ create: 'event_id' }) }],

  /* ---------- Administration ---------- */
  users: ['users', 'Logins', 'username', 'username~! name role*:role active:bool employee_id~:ref(employees) student_id~:ref(students) last_login~',
    { noCreate: 1, noDelete: 1, actions: [{ name: 'user.reset', label: 'Reset password', confirm: 'Create a new temporary password and sign this person out everywhere?' }] }],
  audit_log: ['users', 'Audit trail', 'action', 'at username action entity record_id:num detail', { locked: 1, sort: 'id', desc: 1 }],
  messages: ['messaging', 'Sent notices', 'title', 'title audience channel recipients:num sent_by body:long', { locked: 1 }],
  outbox: ['messaging', 'Email & SMS queue', "'Message '||id", 'channel recipient subject body:long status:select(Queued|Sent|Failed) error', { locked: 1 }],
  files: ['files', 'Files', 'name', 'name* folder visibility:select(Private|Staff|Everyone) size~:num mime~ owner_id~:ref(users) stored^',
    { noCreate: 1, filter: "(t.visibility='Everyone' or t.owner_id=:uid or (t.visibility='Staff' and :staff=1))", self: PUB, ownerEdit: 'owner_id', actions: [{ download: 1, label: 'Download', self: 1 }] }],
};

const humanise = (s: string): string => {
  s = s.replace(/_id$/, '').replace(/_/g, ' ');
  return s[0].toUpperCase() + s.slice(1);
};

export function parseFields(src: string): FieldDef[] {
  // Split on spaces that sit outside parentheses
  const parts = src.trim().split(/\s+(?![^()]*\))/);
  return parts.map(p => {
    const m = /^(\w+)([*!~^]*)(?::(\w+)(?:\(([^)]*)\))?)?(?:=(.+))?$/.exec(p);
    if (!m) throw new Error('Bad field: ' + p);
    const [, name, flags, type = 'text', args, label] = m;
    const f: FieldDef = {
      name,
      type: type as FieldType,
      label: label ? label.replace(/_/g, ' ') : humanise(name),
    };
    if (flags.includes('*')) f.req = 1;
    if (flags.includes('!')) f.unique = 1;
    if (flags.includes('~')) f.ro = 1;
    if (flags.includes('^')) f.hidden = 1;
    if (type === 'select' && args) f.opts = args.split('|');
    if (type === 'ref' && args) f.ref = args;
    return f;
  });
}

export const ENTITIES: Record<string, EntityDef> = {};
for (const [key, [module, label, title, fields, x = {}]] of Object.entries(E)) {
  const actions: EntityActionDef[] = (x.actions || []).map(a => ({
    ...a,
    form: a.form ? parseFields(a.form) : undefined,
  }));
  const self: Record<string, SelfRuleDef> = {};
  for (const [kind, r] of Object.entries(x.self || {})) {
    self[kind] = {
      ...r,
      create: r.create ? r.create.split(' ') : undefined,
      edit: r.edit ? r.edit.split(' ') : undefined,
    };
  }
  const { actions: _a, self: _s, ...rest } = x;
  ENTITIES[key] = { key, module, label, title, fields: parseFields(fields), actions, self, ...rest };
}
for (const e of Object.values(ENTITIES)) {
  for (const f of e.fields) {
    if (f.ref && !ENTITIES[f.ref]) throw new Error(`${e.key}.${f.name} refers to missing ${f.ref}`);
  }
}

/* ---------- Roles ---------- 0 none · 1 view · 2 manage */
export const ROLES: Record<string, string> = {
  admin: 'Administrator',
  principal: 'Principal',
  registrar: 'Registrar',
  accounts: 'Accounts officer',
  hr: 'HR officer',
  faculty: 'Faculty',
  librarian: 'Librarian',
  warden: 'Hostel warden',
  medical: 'Medical officer',
  placement: 'Placement officer',
  frontdesk: 'Front desk & security',
  student: 'Student',
  applicant: 'Applicant',
};

export const PERMS: Record<string, Record<string, number>> = {
  registrar: { setup: 1, calendar: 2, enquiries: 2, admission: 2, students: 2, timetable: 2, attendance: 2, fees: 1, assignments: 1, exams: 2, completion: 2, certificates: 2, programs: 2, courses: 2, grievance: 2, discipline: 2, events: 2, obe: 2, scholarship: 2, campaigns: 2, analytics: 1, alumni: 2, elections: 2, survey: 2, messaging: 2, committee: 2, tasks: 2, studentapp: 1, facultyapp: 1 },
  accounts: { students: 1, programs: 1, fees: 2, accounting: 2, inventory: 2, scholarship: 2, analytics: 1 },
  hr: { employees: 2, hr: 2, tasks: 2, committee: 2, setup: 1 },
  faculty: { calendar: 1, students: 1, timetable: 1, attendance: 2, assignments: 2, exams: 2, programs: 1, courses: 1, obe: 2, facultyapp: 1 },
  librarian: { students: 1, library: 2 },
  warden: { students: 1, hostel: 2, gate: 2 },
  medical: { students: 1, medical: 2 },
  placement: { students: 1, placement: 2, alumni: 2, programs: 1 },
  frontdesk: { students: 1, frontdesk: 2, gate: 2, enquiries: 2, transport: 2, events: 1 },
  student: {},
  applicant: {},
};
PERMS.principal = Object.fromEntries(MODULES.map(m => [m.id, m.id === 'medical' ? 0 : 1]));
PERMS.admin = Object.fromEntries(MODULES.map(m => [m.id, 2]));
