import type { FieldDef } from './types';

export const inr = (n: number | string | null | undefined) =>
  '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const num = (n: number | string | null | undefined) => Number(n || 0).toLocaleString('en-IN');

export const compact = (n: number | string | null | undefined) => {
  const v = Number(n || 0);
  return '₹' + (v >= 1e7 ? (v / 1e7).toFixed(2) + ' Cr' : v >= 1e5 ? (v / 1e5).toFixed(2) + ' L' : num(v));
};

export const pad2 = (n: number) => String(n).padStart(2, '0');

export const isoDay = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const fdate = (s?: string | null) =>
  s ? new Date(s.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

const TONE: Record<string, string> = {
  good: 'Paid|Active|Present|Approved|Admitted|Resolved|Issued|Done|Verified|Published|Converted|Accepted|Offered|Graded|Running|Completed|Sent|Current|Returned|Available|Held',
  warn: 'Unpaid|Part paid|Pending|Requested|Open|New|Submitted|Applied|High|In progress|Under review|Late|Queued|Hearing scheduled|Open for registration|Shortlisted|Interested|To do',
  bad: 'Absent|Rejected|Urgent|Lost|Failed|Cancelled|Severe|Major|Withdrawn|Left|Not selected|Under maintenance',
};

const TONES: Record<string, string> = Object.fromEntries(
  Object.entries(TONE).flatMap(([k, x]) => x.split('|').map(t => [t, k])),
);

export const tone = (v?: string | null) => (v ? TONES[v] || '' : '');

export const CHIPS = new Set(['status', 'priority', 'severity', 'stage']);

export function parseCsv(t: string): Array<Record<string, string>> {
  const rows: string[][] = [[]];
  let c = '';
  let q = false;
  t = t.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          c += '"';
          i++;
        } else {
          q = false;
        }
      } else {
        c += ch;
      }
    } else if (ch === '"') {
      q = true;
    } else if (ch === ',') {
      rows.at(-1)!.push(c);
      c = '';
    } else if (ch === '\n') {
      rows.at(-1)!.push(c.replace(/\r$/, ''));
      c = '';
      rows.push([]);
    } else {
      c += ch;
    }
  }
  rows.at(-1)!.push(c.replace(/\r$/, ''));
  const [head, ...body] = rows.filter(r => r.some(x => x.trim()));
  if (!head) return [];
  return body.map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

export function formatFieldText(f: FieldDef, r: Record<string, any>, roles: Record<string, string>): string {
  const v = r[f.name];
  if (v === null || v === undefined || v === '') return '–';
  if (f.ref) return String(r[f.name + '__label'] ?? v);
  if (f.type === 'money') return inr(v);
  if (f.type === 'num') return f.name === 'size' ? Math.max(1, Math.round(v / 1024)) + ' KB' : /year/.test(f.name) ? String(v) : num(v);
  if (f.type === 'date') return fdate(v);
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (f.type === 'role') return roles[v] || v;
  return String(v);
}
