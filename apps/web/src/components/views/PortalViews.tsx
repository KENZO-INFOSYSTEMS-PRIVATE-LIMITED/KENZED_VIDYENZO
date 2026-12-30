'use client';
import React, { useEffect, useState } from 'react';
import { act } from '@/lib/api';
import { fdate, num } from '@/lib/format';
import type { BootPayload } from '@/lib/types';
import { moduleHref } from '../layout/AppShell';
import { ListOr, Panel, SimpleGrid } from './shared';
import { useToast } from '../ui/ToastProvider';

export function StudentPortalView() {
  const toast = useToast();
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    act('portal.student').then(setData).catch(error => toast(error.message, true));
  }, [toast]);

  if (!data) return <p className="nil" role="status">Loading your student overview…</p>;

  return (
    <>
      <div className="head">
        <h1>{data.student.name}</h1>
        <p>{data.student.program} · {data.student.batch} · {data.day}</p>
      </div>
      <div className="kpis">
        <div><span>Attendance</span><b>{data.attendance}%</b></div>
        <div><span>Attendance requirement</span><b>{data.min}%</b></div>
        {data.cgpa !== null && <div><span>CGPA</span><b>{data.cgpa ?? '–'}</b></div>}
        {data.due !== null && <div><span>Fees due</span><b>{num(data.due)}</b></div>}
        <a href={moduleHref('exams', 'marksheet')}><span>Open results</span><b>View →</b></a>
      </div>
      <div className="cols2">
        <Panel title={`Today's classes · ${data.day}`}>
          <SimpleGrid
            heads={['#Time', 'Course', 'Room', 'Faculty']}
            rows={data.classes.map((c: any) => [`${c.start_time}–${c.end_time}`, c.course, c.room, c.faculty])}
            empty="No classes scheduled for today."
          />
        </Panel>
        <Panel title="Assignments to submit">
          <ListOr
            rows={data.assignments}
            empty="You are up to date on assignments."
            render={(item: any) => (
              <li key={item.id}>
                <span>{item.title}<small>{item.code} · Due {fdate(item.due_on)}</small></span>
              </li>
            )}
          />
        </Panel>
        <Panel title="Upcoming institute dates">
          <ListOr
            rows={data.upcoming}
            empty="No upcoming dates."
            render={(item: any, i) => <li key={`${item.title}-${i}`}><span>{item.title}<small>{item.kind} · {fdate(item.starts_on)}</small></span></li>}
          />
        </Panel>
        <Panel title="Library loans">
          <ListOr
            rows={data.loans}
            empty="You have no books on loan."
            render={(item: any, i) => <li key={`${item.title}-${i}`}><span>{item.title}<small>Due {fdate(item.due_on)}</small></span></li>}
          />
        </Panel>
      </div>
      <div className="quick">
        <a className="btn" href={moduleHref('certificates', 'certificates')}>Request a certificate</a>
        <a className="btn" href={moduleHref('grievance', 'grievances')}>Raise a grievance</a>
        <a className="btn" href={moduleHref('messaging', 'inbox')}>Open inbox{data.votes ? ` · ${data.votes} vote${data.votes === 1 ? '' : 's'} open` : ''}</a>
      </div>
    </>
  );
}

export function FacultyPortalView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    act('portal.faculty').then(setData).catch(error => toast(error.message, true));
  }, [toast]);

  if (!data) return <p className="nil" role="status">Loading your faculty overview…</p>;

  return (
    <>
      <div className="head">
        <h1>{data.employee.name}</h1>
        <p>{data.employee.designation} · Faculty workspace · {data.day}</p>
      </div>
      <div className="kpis">
        <div><span>Courses assigned</span><b>{num(data.courses.length)}</b></div>
        <div><span>Submissions to grade</span><b>{num(data.grading.reduce((total: number, row: any) => total + row.n, 0))}</b></div>
        <div><span>Exams awaiting marks</span><b>{num(data.exams.length)}</b></div>
        <div><span>Open tasks</span><b>{num(data.tasks.length)}</b></div>
      </div>
      <div className="cols2">
        <Panel title={`Today's teaching schedule · ${data.day}`}>
          <SimpleGrid
            heads={['#Time', 'Course', 'Batch', 'Room', '#Attendance']}
            rows={data.classes.map((item: any) => [
              `${item.start_time}–${item.end_time}`,
              item.course,
              item.batch,
              item.room,
              item.marked ? 'Marked' : <a href={moduleHref('attendance', `sheet?course_id=${item.course_id}`)}>Take attendance</a>,
            ])}
            empty="No classes are scheduled for today."
          />
        </Panel>
        <Panel title="Grading queue">
          <ListOr
            rows={data.grading}
            empty="No submissions are waiting to be graded."
            render={(item: any, i) => <li key={`${item.title}-${i}`}><span>{item.title}<small>{num(item.n)} to review</small></span></li>}
          />
        </Panel>
        <Panel title="Exams awaiting marks">
          <ListOr
            rows={data.exams}
            empty="No unpublished exams for your courses."
            render={(item: any) => <li key={item.id}><span>{item.name}<small>{fdate(item.held_on)}</small></span><a className="btn small" href={moduleHref('exams', `marks?exam_id=${item.id}`)}>Enter marks</a></li>}
          />
        </Panel>
        <Panel title="My courses">
          <ListOr
            rows={data.courses}
            empty="No courses are assigned to your account."
            render={(item: any) => <li key={item.id}><span>{item.code} · {item.name}<small>Semester {item.semester} · {num(item.students)} students</small></span></li>}
          />
        </Panel>
        <Panel title="Tasks">
          <ListOr
            rows={data.tasks}
            empty="No open tasks."
            render={(item: any) => <li key={item.id}><span>{item.title}<small>{item.due_on ? `Due ${fdate(item.due_on)}` : item.priority}</small></span><a href={moduleHref('tasks', 'board')}>Open</a></li>}
          />
        </Panel>
      </div>
      <div className="quick">
        <a className="btn" href={moduleHref('attendance', 'sheet')}>Mark attendance</a>
        <a className="btn" href={moduleHref('assignments', boot.entities.submissions ? 'submissions' : 'assignments')}>Assignments</a>
        <a className="btn" href={moduleHref('messaging', 'inbox')}>Open inbox</a>
      </div>
    </>
  );
}

export function ApplicantPortalView() {
  const toast = useToast();
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    act('portal.applicant').then(setData).catch(error => toast(error.message, true));
  }, [toast]);

  if (!data) return <p className="nil" role="status">Loading your application…</p>;
  if (data.staff) {
    return (
      <>
        <div className="head"><h1>Applicant pipeline</h1><p>{data.open ? 'Applications are open.' : 'Applications are currently closed.'}</p></div>
        <Panel title="Applications by stage">
          <SimpleGrid heads={['Status', '#Applications']} rows={data.counts.map((row: any) => [row.label, num(row.value)])} empty="No applications yet." />
        </Panel>
        <a className="btn" href={moduleHref('admission', 'applications')}>Review applications</a>
      </>
    );
  }
  const stages = ['Submitted', 'Under review', 'Shortlisted', 'Offered', 'Admitted'];
  const stage = stages.indexOf(data.status);
  return (
    <>
      <div className="head">
        <h1>Your application</h1>
        <p>{data.program || 'Program not assigned'} · Reference {data.app_no}</p>
      </div>
      <Panel title="Current status">
        <p className="chip">{data.status}</p>
        <ol className="steps" aria-label="Application progress">
          {stages.map((name, i) => <li key={name} className={i < stage ? 'past' : i === stage ? 'on' : ''}>{name}</li>)}
        </ol>
        <p className="hint">Your application status is updated by the admissions office. Keep this reference number for follow-up.</p>
      </Panel>
      <a className="btn" href={moduleHref('messaging', 'inbox')}>Open messages</a>
    </>
  );
}
