'use client';
import React, { useEffect, useState } from 'react';
import { act } from '@/lib/api';
import { isoDay, pad2 } from '@/lib/format';
import type { BootPayload } from '@/lib/types';
import { useToast } from '../ui/ToastProvider';
import { Panel } from './shared';

const SETTINGS_SECTIONS: Array<[string, Array<[string, string, string?]>]> = [
  ['Institute', [['institute_name', 'Name'], ['institute_address', 'Address'], ['institute_phone', 'Phone'], ['institute_email', 'Email']]],
  ['Rules', [['attendance_min', 'Minimum attendance (%)', 'num'], ['loan_days', 'Library loan period (days)', 'num'], ['loan_limit', 'Books per student', 'num'], ['fine_per_day', 'Library fine per day (₹)', 'num'], ['co_target', 'CO attainment target (%)', 'num']]],
  ['Koha library', [['koha_url', 'Koha staff address'], ['koha_user', 'API user'], ['koha_password', 'API password', 'password']]],
  ['Email & SMS gateway', [['gateway_url', 'Gateway address'], ['gateway_token', 'Access token', 'password']]],
];

export function SettingsView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const [vals, setVals] = useState<Record<string, string> | null>(null);
  const can = boot.user.role === 'admin';

  useEffect(() => {
    act('settings.get').then(setVals).catch(e => toast(e.message, true));
  }, [toast]);

  if (!vals) return null;

  return (
    <form
      onSubmit={async e => {
        e.preventDefault();
        try {
          const r = await act('settings.set', vals);
          toast(r.message);
        } catch (err: any) {
          toast(err.message, true);
        }
      }}
    >
      {SETTINGS_SECTIONS.map(([title, fields]) => (
        <Panel key={title} title={title}>
          <div className="grid">
            {fields.map(([name, label, type = 'text']) => (
              <div key={name} className="field">
                <label htmlFor={`set_${name}`}>{label}</label>
                <input
                  id={`set_${name}`}
                  type={type === 'num' ? 'number' : type}
                  step={type === 'num' ? 'any' : undefined}
                  min={type === 'num' ? 0 : undefined}
                  value={vals[name] ?? ''}
                  onChange={e => setVals(prev => ({ ...prev!, [name]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </Panel>
      ))}
      <Panel title="Admissions">
        <label className="check">
          <input
            type="checkbox"
            checked={vals.admissions_open === '1'}
            onChange={e => setVals(prev => ({ ...prev!, admissions_open: e.target.checked ? '1' : '0' }))}
          />{' '}
          Accept online applications
        </label>
      </Panel>
      {can ? (
        <button type="submit" className="primary">
          Save settings
        </button>
      ) : (
        <p className="hint">Only an administrator can change these.</p>
      )}
    </form>
  );
}

export function RolesView() {
  const toast = useToast();
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    act('roles.get').then(setData).catch(e => toast(e.message, true));
  }, [toast]);

  if (!data) return null;
  const roles = Object.entries(data.roles as Record<string, string>).filter(([k]) => !['admin', 'student', 'applicant'].includes(k));
  const getLv = (r: string, m: string) => (data.perms.find((p: any) => p.role === r && p.module === m) || {}).level || 0;

  const setLv = async (role: string, module: string, level: number) => {
    try {
      await act('roles.set', { role, module, level });
      setData((prev: any) => {
        const rest = prev.perms.filter((p: any) => !(p.role === role && p.module === module));
        return { ...prev, perms: [...rest, { role, module, level }] };
      });
      toast('Permission saved.');
    } catch (e: any) {
      toast(e.message, true);
    }
  };

  return (
    <>
      <p className="hint">Changes save at once. Administrators can manage everything. Students and applicants only ever see their own records.</p>
      <div className="scroll">
        <table className="plain matrix">
          <thead>
            <tr>
              <th>Module</th>
              {roles.map(([k, l]) => (
                <th key={k}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.modules.map((m: any) => (
              <tr key={m.id}>
                <td>{m.name}</td>
                {roles.map(([k, l]) => (
                  <td key={k}>
                    <select aria-label={`${l}: ${m.name}`} value={getLv(k, m.id)} onChange={e => setLv(k, m.id, +e.target.value)}>
                      <option value={0}>–</option>
                      <option value={1}>View</option>
                      <option value={2}>Manage</option>
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function CalendarMonthView({ params }: { params: URLSearchParams }) {
  const toast = useToast();
  const raw = params.get('m') || '';
  const cur = /^\d{4}-\d{2}$/.test(raw) ? raw : isoDay(new Date()).slice(0, 7);
  const [y, m] = cur.split('-').map(Number);
  const [entries, setEntries] = useState<any[]>([]);

  useEffect(() => {
    act('calendar.month', { month: cur }).then(setEntries).catch(e => toast(e.message, true));
  }, [cur, toast]);

  const shift = (n: number) => `#/m/calendar/month?m=${isoDay(new Date(y, m - 1 + n, 1)).slice(0, 7)}`;
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(y, m, 0).getDate();
  const T = isoDay(new Date());

  return (
    <>
      <div className="tools">
        <a className="btn" href={shift(-1)}>
          Previous
        </a>
        <h2>{new Date(y, m - 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
        <a className="btn" href={shift(1)}>
          Next
        </a>
      </div>
      <div className="month">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => (
          <b key={x}>{x}</b>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <div key={`off-${i}`} className="off" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const k = `${cur}-${pad2(i + 1)}`;
          const ev = entries.filter(e => e.starts_on <= k && e.ends_on >= k);
          return (
            <div key={k} className={`${k === T ? 'now' : ''} ${ev.length ? 'has' : ''}`}>
              <i>{i + 1}</i>
              {ev.map((e, ei) => (
                <span key={ei} className={`ev ${e.kind}`} title={`${e.kind}: ${e.title}`}>
                  {e.title}
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function TimetableGridView({ boot }: { boot: BootPayload }) {
  const toast = useToast();
  const ttMod = boot.modules.find(m => m.id === 'timetable');
  const [batches, setBatches] = useState<Array<{ id: number; label: string }>>([]);
  const [batchId, setBatchId] = useState('');
  const [slots, setSlots] = useState<any[] | null>(null);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const load = (bid: string) => {
    act('timetable.grid', { batch_id: bid || null }).then(setSlots).catch(e => toast(e.message, true));
  };

  useEffect(() => {
    if (ttMod && ttMod.level) {
      import('@/lib/api').then(({ fetchOptions }) =>
        fetchOptions('batches').then(list => {
          setBatches(list as any);
          const init = boot.user.role !== 'faculty' && list[0] ? String(list[0].id) : '';
          setBatchId(init);
          load(init);
        }),
      );
    } else {
      load('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {ttMod && ttMod.level > 0 && (
        <form
          className="ask"
          onSubmit={e => {
            e.preventDefault();
            load(batchId);
          }}
        >
          <div className="field">
            <label htmlFor="tt_b">{boot.user.employee_id ? 'Batch (leave empty for my own classes)' : 'Batch'}</label>
            <select id="tt_b" value={batchId} onChange={e => setBatchId(e.target.value)}>
              <option value="">Choose…</option>
              {batches.map(b => (
                <option key={b.id} value={String(b.id)}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="primary">
            Show
          </button>
        </form>
      )}
      {slots &&
        (slots.length ? (
          <div className="week">
            {days.map(x => (
              <section key={x}>
                <h2>{x}</h2>
                {slots
                  .filter(s => s.day === x)
                  .map((s, i) => (
                    <div key={i} className="slot">
                      <time>
                        {s.start_time}–{s.end_time}
                      </time>
                      <b>{s.course}</b>
                      <span>
                        {s.room} · {batchId || boot.user.kind === 'student' ? s.faculty : s.batch}
                      </span>
                    </div>
                  ))}
                {!slots.some(s => s.day === x) && <p className="nil">No classes</p>}
              </section>
            ))}
          </div>
        ) : (
          <p className="nil">No classes are scheduled.</p>
        ))}
    </>
  );
}
