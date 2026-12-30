'use client';
import React, { useEffect, useState } from 'react';
import { act, api, clearOptionsCache, fetchOptions } from '@/lib/api';
import { isoDay } from '@/lib/format';
import type { BootPayload, OptionItem } from '@/lib/types';
import { ConfirmDialog } from '../ui/Dialog';
import { useToast } from '../ui/ToastProvider';
import { Panel, SimpleGrid } from './shared';

async function loadMyCourses(boot: BootPayload): Promise<OptionItem[]> {
  if (boot.user.role === 'faculty') {
    const d = await act('portal.faculty');
    return d.courses.map((c: any) => ({ id: c.id, label: `${c.code} · ${c.name}` }));
  }
  return fetchOptions('courses');
}

export function AttendanceSheetView({ boot, params }: { boot: BootPayload; params: URLSearchParams }) {
  const toast = useToast();
  const [courses, setCourses] = useState<OptionItem[]>([]);
  const [courseId, setCourseId] = useState(params.get('course_id') || '');
  const [date, setDate] = useState(isoDay(new Date()));
  const [sheet, setSheet] = useState<{ saved: boolean; rows: Array<{ id: number; name: string; roll_no: string; status: string }> } | null>(null);

  const open = (cid: string, dt: string) => {
    if (!cid || !dt) return;
    act('attendance.sheet', { course_id: Number(cid), date: dt })
      .then(setSheet)
      .catch(e => toast(e.message, true));
  };

  useEffect(() => {
    loadMyCourses(boot).then(list => {
      setCourses(list);
      const init = params.get('course_id');
      if (init) open(init, date);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const presentCount = sheet ? sheet.rows.filter(r => r.status === 'Present' || r.status === 'Late').length : 0;

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          open(courseId, date);
        }}
      >
        <div className="field">
          <label htmlFor="att_c">Course</label>
          <select id="att_c" required value={courseId} onChange={e => setCourseId(e.target.value)}>
            <option value="">Choose…</option>
            {courses.map(c => (
              <option key={String(c.id)} value={String(c.id)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="att_d">Date</label>
          <input id="att_d" type="date" required value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <button type="submit" className="primary">
          Open sheet
        </button>
      </form>

      {sheet &&
        (sheet.rows.length ? (
          <>
            <div className="tools">
              <p>{sheet.saved ? 'Already marked. You can correct it here.' : 'Everyone starts as present. Change only the exceptions.'}</p>
              <span className="gap" />
              <b>
                {presentCount} of {sheet.rows.length} present
              </b>
              <button
                type="button"
                className="primary"
                onClick={async () => {
                  try {
                    const r = await act('attendance.save', {
                      course_id: Number(courseId),
                      date,
                      rows: sheet.rows.map(row => ({ id: row.id, status: row.status })),
                    });
                    toast(r.message);
                  } catch (e: any) {
                    toast(e.message, true);
                  }
                }}
              >
                Save attendance
              </button>
            </div>
            <div className="roll">
              {sheet.rows.map(r => (
                <fieldset key={r.id}>
                  <legend>
                    {r.name} <small>{r.roll_no}</small>
                  </legend>
                  {['Present', 'Absent', 'Late', 'Excused'].map(s => (
                    <label key={s}>
                      <input
                        type="radio"
                        name={`s${r.id}`}
                        value={s}
                        checked={r.status === s}
                        onChange={() =>
                          setSheet(prev => prev && { ...prev, rows: prev.rows.map(x => (x.id === r.id ? { ...x, status: s } : x)) })
                        }
                      />
                      <span>{s}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </>
        ) : (
          <p className="nil">No active students take this course this semester.</p>
        ))}
    </>
  );
}

export function AttendanceSummaryView() {
  const toast = useToast();
  const [courses, setCourses] = useState<OptionItem[]>([]);
  const [courseId, setCourseId] = useState('');
  const [d, setD] = useState<any>(null);

  const load = (cid: string) => {
    act('attendance.summary', { course_id: cid || null }).then(setD).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    fetchOptions('courses').then(setCourses);
    load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const low = d ? d.rows.filter((r: any) => r.pct < d.min).length : 0;

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          load(courseId);
        }}
      >
        <div className="field">
          <label htmlFor="as_c">Course</label>
          <select id="as_c" value={courseId} onChange={e => setCourseId(e.target.value)}>
            <option value="">All courses</option>
            {courses.map(c => (
              <option key={String(c.id)} value={String(c.id)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Show
        </button>
      </form>
      {d && (
        <>
          <p>
            {low} of {d.rows.length} students are below {d.min}%. Lowest first.
          </p>
          <SimpleGrid
            heads={['Student', 'Roll no.', 'Batch', '#Classes', '#Attended', '#Attendance', 'Standing']}
            rows={d.rows.map((r: any) => [
              r.name,
              r.roll_no,
              r.batch,
              r.classes,
              r.attended,
              r.pct + '%',
              r.pct < d.min ? <span className="chip bad">Shortage</span> : <span className="chip good">On track</span>,
            ])}
          />
        </>
      )}
    </>
  );
}

export function MarksEntryView({ boot, params }: { boot: BootPayload; params: URLSearchParams }) {
  const toast = useToast();
  const [exams, setExams] = useState<OptionItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [examId, setExamId] = useState(params.get('exam_id') || '');
  const [sheet, setSheet] = useState<any>(null);

  const open = (eid: string) => {
    if (!eid) return;
    act('exam.sheet', { exam_id: Number(eid) }).then(setSheet).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    (async () => {
      const mine = boot.user.role === 'faculty' ? new Set((await loadMyCourses(boot)).map(c => c.id)) : null;
      const d = await api<{ rows: any[] }>('e/exams?size=200&f_published=0');
      const list = d.rows.filter(x => !mine || mine.has(x.course_id)).map(x => ({ id: x.id, label: x.name }));
      setExams(list);
      setLoaded(true);
      const init = params.get('exam_id');
      if (init) open(init);
    })().catch(e => toast(e.message, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loaded && !exams.length) return <p className="nil">Every exam is published. Add a new exam to enter marks.</p>;

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          open(examId);
        }}
      >
        <div className="field">
          <label htmlFor="mk_ex">Unpublished exam</label>
          <select id="mk_ex" required value={examId} onChange={e => setExamId(e.target.value)}>
            <option value="">Choose…</option>
            {exams.map(x => (
              <option key={String(x.id)} value={String(x.id)}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Open mark list
        </button>
      </form>
      {sheet &&
        (sheet.rows.length ? (
          <>
            <div className="tools">
              <p>Out of {sheet.exam.max_marks}. Leave blank if not marked yet.</p>
              <span className="gap" />
              <button
                type="button"
                className="primary"
                onClick={async () => {
                  try {
                    const r = await act('exam.save', {
                      exam_id: Number(examId),
                      rows: sheet.rows.map((x: any) => ({
                        id: x.id,
                        marks: x.absent || x.marks === '' || x.marks === null ? null : +x.marks,
                        absent: !!x.absent,
                      })),
                    });
                    toast(r.message + ' Publish the exam when every student is marked.');
                  } catch (e: any) {
                    toast(e.message, true);
                  }
                }}
              >
                Save marks
              </button>
            </div>
            <SimpleGrid
              heads={['Student', 'Roll no.', '#Marks', 'Absent']}
              rows={sheet.rows.map((r: any) => [
                r.name,
                r.roll_no,
                <input
                  key={`m-${r.id}`}
                  type="number"
                  className="mk"
                  min={0}
                  max={sheet.exam.max_marks}
                  step={0.5}
                  disabled={!!r.absent}
                  value={r.absent ? '' : r.marks ?? ''}
                  aria-label={`Marks for ${r.name}`}
                  onChange={e =>
                    setSheet((prev: any) => ({
                      ...prev,
                      rows: prev.rows.map((x: any) => (x.id === r.id ? { ...x, marks: e.target.value } : x)),
                    }))
                  }
                />,
                <input
                  key={`a-${r.id}`}
                  type="checkbox"
                  checked={!!r.absent}
                  aria-label={`${r.name} was absent`}
                  onChange={e =>
                    setSheet((prev: any) => ({
                      ...prev,
                      rows: prev.rows.map((x: any) => (x.id === r.id ? { ...x, absent: e.target.checked, marks: e.target.checked ? '' : x.marks } : x)),
                    }))
                  }
                />,
              ])}
            />
          </>
        ) : (
          <p className="nil">No active students take this course this semester.</p>
        ))}
    </>
  );
}

export function MarksheetView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const [students, setStudents] = useState<OptionItem[]>([]);
  const [studentId, setStudentId] = useState('');
  const [d, setD] = useState<any>(null);

  const load = (sid?: string) => {
    act('results', sid ? { student_id: Number(sid) } : {}).then(setD).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    if (boot.user.kind === 'student') load();
    else fetchOptions('students').then(setStudents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {boot.user.kind !== 'student' && (
        <form
          className="ask"
          onSubmit={e => {
            e.preventDefault();
            if (studentId) load(studentId);
          }}
        >
          <div className="field">
            <label htmlFor="ms_s">Student</label>
            <select id="ms_s" required value={studentId} onChange={e => setStudentId(e.target.value)}>
              <option value="">Choose…</option>
              {students.map(s => (
                <option key={String(s.id)} value={String(s.id)}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="primary">
            Show
          </button>
        </form>
      )}
      {d && (
        <>
          <div className="tools">
            <div className="kpis">
              <div>
                <span>CGPA</span>
                <b>{d.cgpa ?? '–'}</b>
              </div>
              <div>
                <span>Credits earned</span>
                <b>{d.earned}</b>
              </div>
            </div>
            <span className="gap" />
            <a className="btn" target="_blank" rel="noreferrer" href={`/print/marksheet/${d.student.id}`}>
              Print mark-sheet
            </a>
          </div>
          {d.semesters.length ? (
            d.semesters.map((s: any) => (
              <Panel key={s.semester} title={`Semester ${s.semester}, SGPA ${s.sgpa}`}>
                <SimpleGrid
                  heads={['Course', 'Code', '#Credits', '#Marks', 'Grade']}
                  rows={s.courses.map((c: any) => [c.name, c.code, c.credits, c.pct + '%', c.grade])}
                />
              </Panel>
            ))
          ) : (
            <p className="nil">No published results yet.</p>
          )}
        </>
      )}
    </>
  );
}

export function ClearanceView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const [students, setStudents] = useState<OptionItem[]>([]);
  const [studentId, setStudentId] = useState('');
  const [d, setD] = useState<any>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const canManage = (boot.modules.find(m => m.id === 'completion')?.level || 0) > 1;

  const check = (sid: string) => {
    act('completion.check', { student_id: Number(sid) }).then(setD).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    fetchOptions('students').then(setStudents);
  }, []);

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          if (studentId) check(studentId);
        }}
      >
        <div className="field">
          <label htmlFor="cl_s">Student</label>
          <select id="cl_s" required value={studentId} onChange={e => setStudentId(e.target.value)}>
            <option value="">Choose…</option>
            {students.map(s => (
              <option key={String(s.id)} value={String(s.id)}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Check
        </button>
      </form>
      {d && (
        <Panel title={`${d.student.name}, ${d.student.roll_no}`}>
          <p>
            {d.student.program} · {d.student.batch} · CGPA {d.cgpa ?? '–'}
          </p>
          <ul className="checks">
            {d.checks.map((c: any, i: number) => (
              <li key={i} className={c.ok ? 'ok' : 'no'}>
                <b>{c.label}</b>
                <span>{c.detail}</span>
              </li>
            ))}
          </ul>
          {d.done ? (
            <p>This student has already completed.</p>
          ) : (
            canManage && (
              <>
                <button type="button" className="primary" disabled={!d.ready} onClick={() => setConfirmOpen(true)}>
                  Mark as completed
                </button>
                {!d.ready && <p className="hint">Clear every item above first.</p>}
              </>
            )
          )}
        </Panel>
      )}
      {confirmOpen && d && (
        <ConfirmDialog
          message={`Mark ${d.student.name} as graduated?`}
          confirmLabel="Mark as completed"
          onCancel={() => setConfirmOpen(false)}
          onConfirm={async () => {
            setConfirmOpen(false);
            try {
              const r = await act('completion.complete', { student_id: Number(studentId) });
              toast(r.message);
              clearOptionsCache();
              check(studentId);
            } catch (e: any) {
              toast(e.message, true);
            }
          }}
        />
      )}
    </>
  );
}

export function AttainmentView() {
  const toast = useToast();
  const [courses, setCourses] = useState<OptionItem[]>([]);
  const [courseId, setCourseId] = useState('');
  const [d, setD] = useState<any>(null);

  useEffect(() => {
    fetchOptions('courses').then(setCourses);
  }, []);

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          if (courseId) act('obe.attainment', { course_id: Number(courseId) }).then(setD).catch(err => toast(err.message, true));
        }}
      >
        <div className="field">
          <label htmlFor="ob_c">Course</label>
          <select id="ob_c" required value={courseId} onChange={e => setCourseId(e.target.value)}>
            <option value="">Choose…</option>
            {courses.map(c => (
              <option key={String(c.id)} value={String(c.id)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Calculate
        </button>
      </form>
      {d &&
        (!d.cos.length ? (
          <p className="nil">This course has no outcomes yet. Add COs, link them to exams and map them to POs.</p>
        ) : (
          <>
            <Panel title="Course outcomes">
              <SimpleGrid
                heads={['Code', 'Outcome', `#Scored ${d.target}% or more`, '#Level']}
                rows={d.cos.map((c: any) => [c.code, c.statement, c.pct === null ? '–' : c.pct + '%', c.level ?? '–'])}
              />
              <p className="hint">Level 3: 70% of students or more. Level 2: 60%. Level 1: 50%.</p>
            </Panel>
            <Panel title="Program outcomes">
              <SimpleGrid
                heads={['Code', 'Outcome', ...d.cos.map((c: any) => '#' + c.code), '#Attainment']}
                rows={d.pos.map((p: any) => [p.code, p.statement, ...d.cos.map((c: any) => p.links[c.code] || '–'), <b key="v">{p.value ?? '–'}</b>])}
                empty="Map the course outcomes to program outcomes first."
              />
            </Panel>
          </>
        ))}
    </>
  );
}
