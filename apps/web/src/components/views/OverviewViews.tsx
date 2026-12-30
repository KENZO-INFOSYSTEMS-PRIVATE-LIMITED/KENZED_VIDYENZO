'use client';
import React, { useEffect, useState } from 'react';
import { act, fetchOptions } from '@/lib/api';
import { compact, fdate, num } from '@/lib/format';
import type { BootPayload, OptionItem } from '@/lib/types';
import { firstTabOf, moduleHref } from '../layout/AppShell';
import { BarsChart, ColumnsChart, LineChart } from '../ui/Charts';
import { useToast } from '../ui/ToastProvider';
import { ListOr, Panel } from './shared';

export function HomeView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);

  useEffect(() => {
    act('dashboard').then(setD).catch(e => toast(e.message, true));
  }, [toast]);

  if (!d) return null;
  const hr = new Date().getHours();
  return (
    <>
      <div className="head">
        <h1>
          Good {hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, {boot.user.name.split(' ')[0]}
        </h1>
        <p>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
      {d.kpis.length > 0 && (
        <div className="kpis">
          {d.kpis.map((k: any, i: number) => (
            <a key={i} href={k.link}>
              <span>{k.label}</span>
              <b>{k.unit === '₹' ? compact(k.value) : num(k.value)}</b>
            </a>
          ))}
        </div>
      )}
      <div className="cols2">
        <Panel title="Waiting for action">
          <ListOr
            rows={d.queue}
            empty="You are all caught up."
            render={(q: any, i) => (
              <li key={i}>
                <a href={q.link}>
                  <span>{q.label}</span>
                  <b>{num(q.n)}</b>
                </a>
              </li>
            )}
          />
        </Panel>
        <Panel title="Coming up">
          <ListOr
            rows={d.calendar}
            empty="No upcoming entries."
            render={(c: any, i) => (
              <li key={i}>
                <span>{c.title}</span>
                <small>
                  {c.kind} · {fdate(c.starts_on)}
                </small>
              </li>
            )}
          />
        </Panel>
        {d.attendance && (
          <Panel title="Attendance, last 14 teaching days">
            <LineChart rows={d.attendance} />
          </Panel>
        )}
        {d.tasks.length > 0 && (
          <Panel title="My tasks">
            <ListOr
              rows={d.tasks}
              empty=""
              render={(t: any, i) => (
                <li key={i}>
                  <a href="#/m/tasks/board">
                    <span>{t.title}</span>
                    <small>{t.due_on ? 'Due ' + fdate(t.due_on) : ''}</small>
                  </a>
                </li>
              )}
            />
          </Panel>
        )}
      </div>
    </>
  );
}

export function ModulesView({ boot }: { boot: BootPayload }) {
  return (
    <>
      <div className="head">
        <h1>All modules</h1>
        <p>{boot.modules.length} available to you</p>
      </div>
      {boot.groups.map(g => {
        const ms = boot.modules.filter(m => m.group === g);
        if (!ms.length) return null;
        return (
          <React.Fragment key={g}>
            <h2 className="grp">{g}</h2>
            <div className="mods">
              {ms.map(m => (
                <a key={m.id} href={moduleHref(m.id, firstTabOf(m))}>
                  <b>{m.name}</b>
                  <span>{m.desc}</span>
                </a>
              ))}
            </div>
          </React.Fragment>
        );
      })}
    </>
  );
}

export function AnalyticsView() {
  const toast = useToast();
  const [programs, setPrograms] = useState<OptionItem[]>([]);
  const [programId, setProgramId] = useState('');
  const [d, setD] = useState<any>(null);

  const load = (pid: string) => {
    act('analytics', { program_id: pid || null }).then(setD).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    fetchOptions('programs').then(setPrograms);
    load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <form
        className="ask"
        onSubmit={e => {
          e.preventDefault();
          load(programId);
        }}
      >
        <div className="field">
          <label htmlFor="an_prog">Program</label>
          <select id="an_prog" value={programId} onChange={e => setProgramId(e.target.value)}>
            <option value="">All programs</option>
            {programs.map(p => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Apply
        </button>
      </form>
      {d && (
        <div className="cols2">
          <Panel title="Admissions funnel">
            <BarsChart rows={d.funnel} />
          </Panel>
          <Panel title="Where enquiries come from">
            <BarsChart rows={d.sources} />
          </Panel>
          <Panel title="Active students by program">
            <BarsChart rows={d.programs} />
          </Panel>
          <Panel title="Fees collected each month">
            <ColumnsChart
              rows={d.collections.map((r: any) => ({
                label: new Date(r.label + '-15').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
                value: r.value,
              }))}
              fmt={compact}
            />
          </Panel>
          <Panel title="Fees outstanding by program">
            <BarsChart rows={d.dues} fmt={compact} />
          </Panel>
          <Panel title="Lowest attendance by course">
            <BarsChart rows={d.attendance} fmt={v => v + '%'} />
          </Panel>
          <Panel title="Course grades awarded">
            <ColumnsChart rows={d.grades} />
          </Panel>
          <Panel title="Placement applications by stage">
            <BarsChart rows={d.placements} />
          </Panel>
        </div>
      )}
    </>
  );
}
