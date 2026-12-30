'use client';
import React from 'react';
import { CHIPS, fdate, inr, num, tone } from '@/lib/format';
import type { FieldDef } from '@/lib/types';

export function Chip({ value }: { value?: string | null }) {
  if (!value) return null;
  return <span className={`chip ${tone(value)}`}>{value}</span>;
}

export function FieldValue({ f, r, roles }: { f: FieldDef; r: Record<string, any>; roles: Record<string, string> }) {
  const v = r[f.name];
  if (v === null || v === undefined || v === '') return <span className="nil">–</span>;
  if (f.ref) return <>{r[f.name + '__label'] ?? v}</>;
  if (f.type === 'file') return <a href={`/files/${v}`}>{r[f.name + '__label'] || 'File'}</a>;
  if (f.type === 'money') return <>{inr(v)}</>;
  if (f.type === 'num') return <>{f.name === 'size' ? Math.max(1, Math.round(v / 1024)) + ' KB' : /year/.test(f.name) ? v : num(v)}</>;
  if (f.type === 'date') return <>{fdate(v)}</>;
  if (f.type === 'bool') return <>{v ? 'Yes' : 'No'}</>;
  if (f.type === 'role') return <>{roles[v] || v}</>;
  if (CHIPS.has(f.name)) return <Chip value={String(v)} />;
  return <>{String(v)}</>;
}
