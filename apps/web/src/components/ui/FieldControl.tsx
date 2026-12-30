'use client';
import React, { useEffect, useId, useState } from 'react';
import { fetchOptions } from '@/lib/api';
import type { FieldDef, OptionItem } from '@/lib/types';

export function FieldControl({
  f,
  value,
  roles,
  onChange,
}: {
  f: FieldDef;
  value: any;
  roles: Record<string, string>;
  onChange: (name: string, val: any) => void;
}) {
  const id = useId();
  const [opts, setOpts] = useState<OptionItem[]>([]);
  const [textVal, setTextVal] = useState<string>('');

  useEffect(() => {
    if (f.type !== 'ref' || !f.ref) return;
    let active = true;
    fetchOptions(f.ref).then(list => {
      if (!active) return;
      const copy = [...list];
      if (value !== '' && value !== null && value !== undefined && !copy.some(x => String(x.id) === String(value))) {
        copy.push({ id: value, label: f.current || '#' + value });
      }
      setOpts(copy);
      const found = copy.find(x => String(x.id) === String(value));
      if (copy.length > 40) {
        setTextVal(value ? (found ? found.label : f.current || '') : '');
      }
    });
    return () => {
      active = false;
    };
  }, [f.type, f.ref, f.current, value]);

  if (f.type === 'bool') {
    return (
      <label className="check">
        <input type="checkbox" checked={!!value} onChange={e => onChange(f.name, e.target.checked)} /> {f.label}
      </label>
    );
  }

  let control: React.ReactNode;
  const v = value ?? '';

  if (f.type === 'long') {
    control = <textarea id={id} rows={3} required={!!f.req} value={v} onChange={e => onChange(f.name, e.target.value)} />;
  } else if (f.type === 'select' || f.type === 'role') {
    const items =
      f.type === 'role'
        ? Object.entries(roles).filter(([k]) => !['student', 'applicant'].includes(k) || k === v)
        : (f.opts || []).map(x => [x, x] as [string, string]);
    control = (
      <select id={id} required={!!f.req} value={String(v)} onChange={e => onChange(f.name, e.target.value)}>
        {(!v || !f.req) && <option value="">Choose…</option>}
        {items.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    );
  } else if (f.type === 'ref') {
    if (opts.length <= 40) {
      control = (
        <select id={id} required={!!f.req} value={String(v)} onChange={e => onChange(f.name, e.target.value)}>
          <option value="">{f.none || 'Choose…'}</option>
          {opts.map(x => (
            <option key={String(x.id)} value={String(x.id)}>
              {x.label}
            </option>
          ))}
        </select>
      );
    } else {
      const listId = `${id}-list`;
      control = (
        <>
          <input
            id={id}
            list={listId}
            autoComplete="off"
            placeholder="Type to search…"
            required={!!f.req}
            value={textVal}
            onChange={e => {
              const t = e.target.value;
              setTextVal(t);
              const match = opts.find(x => x.label.toLowerCase() === t.trim().toLowerCase());
              onChange(f.name, match ? match.id : t.trim() ? '__INVALID__' : '');
            }}
          />
          <datalist id={listId}>
            {opts.map(x => (
              <option key={String(x.id)} value={x.label} />
            ))}
          </datalist>
        </>
      );
    }
  } else if (f.type === 'file') {
    control = (
      <>
        <input
          id={id}
          type="file"
          required={!!f.req && !v}
          onChange={e => onChange(f.name, e.target.files?.[0] ?? null)}
        />
        {v && typeof v !== 'object' && <small>Leave empty to keep the current file.</small>}
      </>
    );
  } else {
    const typeMap: Record<string, string> = {
      num: 'number',
      money: 'number',
      date: 'date',
      time: 'time',
      email: 'email',
      phone: 'tel',
      password: 'password',
    };
    const inputType = typeMap[f.type] || 'text';
    control = (
      <input
        id={id}
        type={inputType}
        required={!!f.req}
        step={inputType === 'number' ? 'any' : undefined}
        min={inputType === 'number' ? 0 : undefined}
        value={v}
        onChange={e => onChange(f.name, e.target.value)}
      />
    );
  }

  return (
    <div className={`field ${f.type === 'long' ? 'wide' : ''}`}>
      <label htmlFor={id}>
        {f.label}
        {f.req ? <i aria-hidden="true"> *</i> : null}
      </label>
      {control}
    </div>
  );
}
