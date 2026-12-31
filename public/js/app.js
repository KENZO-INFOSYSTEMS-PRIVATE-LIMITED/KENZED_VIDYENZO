'use strict';
/* Core: templating, API, shell, record tables and forms. Module screens live in views.js */

/* ---------- Safe templating: every value is escaped unless it came from html`` ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const flat = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(flat).join('') : v === false || v === null || v === undefined ? '' : esc(v);
const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + flat(v[i - 1]) + x));
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const put = (el, t) => { el.innerHTML = flat(t); return el; };

/* ---------- Formatting ---------- */
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const num = n => Number(n || 0).toLocaleString('en-IN');
const compact = n => '₹' + (n >= 1e7 ? (n / 1e7).toFixed(2) + ' Cr' : n >= 1e5 ? (n / 1e5).toFixed(2) + ' L' : num(n));
const pad2 = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fdate = s => s ? new Date(s.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const TONE = {
  good: 'Paid|Active|Present|Approved|Admitted|Resolved|Issued|Done|Verified|Published|Converted|Accepted|Offered|Graded|Running|Completed|Sent|Current|Returned|Available|Held',
  warn: 'Unpaid|Part paid|Pending|Requested|Open|New|Submitted|Applied|High|In progress|Under review|Late|Queued|Hearing scheduled|Open for registration|Shortlisted|Interested|To do',
  bad: 'Absent|Rejected|Urgent|Lost|Failed|Cancelled|Severe|Major|Withdrawn|Left|Not selected|Under maintenance',
};
const TONES = Object.fromEntries(Object.entries(TONE).flatMap(([k, x]) => x.split('|').map(t => [t, k])));
const tone = v => TONES[v] || '';
const chip = v => v ? html`<span class="chip ${tone(v)}">${v}</span>` : '';
const CHIPS = new Set(['status', 'priority', 'severity', 'stage']);
function show(f, r) {
  const v = r[f.name];
  if (v === null || v === undefined || v === '') return html`<span class="nil">–</span>`;
  if (f.ref) return r[f.name + '__label'] ?? v;
  if (f.type === 'file') return html`<a href="/files/${v}">${r[f.name + '__label'] || 'File'}</a>`;
  if (f.type === 'money') return inr(v); if (f.type === 'num') return f.name === 'size' ? Math.max(1, Math.round(v / 1024)) + ' KB' : /year/.test(f.name) ? v : num(v);
  if (f.type === 'date') return fdate(v); if (f.type === 'bool') return v ? 'Yes' : 'No'; if (f.type === 'role') return S.roles[v] || v;
  return CHIPS.has(f.name) ? chip(v) : v;
}

/* ---------- API ---------- */
let S = null; // boot payload
async function api(path, { method = 'GET', body, raw } = {}) {
  let r; try { r = await fetch('/api/' + path, { method, headers: { 'X-Vidyenzo': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body && JSON.stringify(body) }); } catch { throw new Error('Cannot reach the server. Check your connection.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && S) { S = null; signIn(); throw new Error('Your session has ended. Please sign in again.'); }
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
}
const act = (name, body = {}) => api('action/' + name, { method: 'POST', body });
const optCache = new Map();
const options = ref => { if (!optCache.has(ref)) optCache.set(ref, api('options/' + ref).catch(() => [])); return optCache.get(ref); };
function toast(msg, bad) { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), bad ? 7000 : 4000); }
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

/* ---------- Dialogs ---------- */
function dialog(title, body, foot = '') {
  const d = document.createElement('dialog');
  put(d, html`<div class="dlg"><header><h2>${title}</h2><button type="button" class="icon" data-close aria-label="Close">×</button></header><div class="dlg-body">${body}</div>${foot && html`<footer>${foot}</footer>`}</div>`);
  document.body.append(d); d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }); d.showModal(); return d;
}
const confirmBox = (msg, yes = 'Continue') => new Promise(ok => { const d = dialog('Please confirm', html`<p>${msg}</p>`, html`<button data-close>Cancel</button><button class="primary" id="yes">${yes}</button>`); let r = false; $('#yes', d).onclick = () => { r = true; d.close(); }; d.addEventListener('close', () => ok(r)); });
const showLogin = c => dialog('Login details', html`<p>Give these to the person now. The password is shown only once, and they will choose a new one when they sign in.</p><dl class="facts"><div><dt>Username</dt><dd><code>${c.username}</code></dd></div><div><dt>One-time password</dt><dd><code>${c.password}</code></dd></div></dl>`, html`<button class="primary" data-close>Done</button>`);

/* ---------- Form controls ---------- */
let uidN = 0;
async function control(f, v) {
  const id = 'f' + (++uidN), req = f.req ? 'required' : '', a = html`id="${id}" name="${f.name}" ${new Raw(req)}`; let c;
  v ??= '';
  if (f.type === 'long') c = html`<textarea ${a} rows="3">${v}</textarea>`;
  else if (f.type === 'bool') return html`<label class="check"><input type="checkbox" name="${f.name}" ${new Raw(v ? 'checked' : '')}> ${f.label}</label>`;
  else if (f.type === 'select' || f.type === 'role') {
    const o = f.type === 'role' ? Object.entries(S.roles).filter(([k]) => !['student', 'applicant'].includes(k) || k === v) : f.opts.map(x => [x, x]);
    c = html`<select ${a}>${(!v || !f.req) && html`<option value="">Choose…</option>`}${o.map(([k, l]) => html`<option value="${k}" ${new Raw(String(k) === String(v) ? 'selected' : '')}>${l}</option>`)}</select>`;
  } else if (f.type === 'ref') {
    const o = await options(f.ref), cur = o.find(x => String(x.id) === String(v));
    if (v && !cur) o.push({ id: v, label: f.current || '#' + v });
    c = o.length <= 40 ? html`<select ${a}><option value="">${f.none || 'Choose…'}</option>${o.map(x => html`<option value="${x.id}" ${new Raw(String(x.id) === String(v) ? 'selected' : '')}>${x.label}</option>`)}</select>`
      : html`<input ${a} data-ref="${f.ref}" list="${id}l" autocomplete="off" placeholder="Type to search…" value="${v ? (cur ? cur.label : f.current) : ''}"><datalist id="${id}l">${o.map(x => html`<option value="${x.label}">`)}</datalist>`;
  } else if (f.type === 'file') c = html`<input type="file" ${v ? html`id="${id}" name="${f.name}"` : a}>${v && html`<small>Leave empty to keep the current file.</small>`}`;
  else { const t = { num: 'number', money: 'number', date: 'date', time: 'time', email: 'email', phone: 'tel', password: 'password' }[f.type] || 'text'; c = html`<input type="${t}" ${a} value="${v}" ${t === 'number' ? new Raw('step="any" min="0"') : ''}>`; }
  return html`<div class="field ${f.type === 'long' ? 'wide' : ''}"><label for="${id}">${f.label}${f.req ? html`<i aria-hidden="true"> *</i>` : ''}</label>${c}</div>`;
}
async function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.name]; if (!el) continue;
    if (f.type === 'bool') out[f.name] = el.checked;
    else if (f.type === 'file') { if (el.files[0]) out[f.name] = (await upload(el.files[0])).id; }
    else if (el.dataset.ref) { const t = el.value.trim(); if (!t) out[f.name] = null; else { const o = (await options(el.dataset.ref)).find(x => x.label.toLowerCase() === t.toLowerCase()); if (!o) throw new Error(`${f.label}: choose an entry from the list.`); out[f.name] = o.id; } }
    else out[f.name] = el.value === '' ? null : el.value;
  }
  return out;
}
const upload = (file, q = {}) => { if (file.size > 10485760) throw new Error('Files can be up to 10 MB.'); return api('upload?' + new URLSearchParams({ name: file.name, ...q }), { method: 'POST', body: file, raw: true }); };
async function formDialog(title, fields, values, submitLabel, onSubmit) {
  const d = dialog(title, html`<form id="frm" class="grid">${await Promise.all(fields.map(f => control({ ...f, current: values[f.name + '__label'] }, values[f.name])))}<p class="err wide" role="alert" hidden></p></form>`, html`<button data-close>Cancel</button><button class="primary" type="submit" form="frm">${submitLabel}</button>`);
  $('#frm', d).onsubmit = async e => {
    e.preventDefault(); const b = $('button[type=submit]', d); b.disabled = true;
    try { await onSubmit(await readForm(e.target, fields)); d.close(); } catch (x) { const p = $('.err', d); p.hidden = false; p.textContent = x.message; } b.disabled = false;
  };
  return d;
}

/* ---------- Record tables ---------- */
const eligible = (a, r) => !a.when || Object.entries(a.when).every(([k, v]) => v.includes(r[k] ?? null));
async function runAction(a, r, done) {
  if (a.print) return window.open(`/print/${a.print}/${r.id}`, '_blank');
  if (a.download) return void (location.href = '/files/' + r.id);
  const go = async body => {
    const x = await act(a.name, { id: r.id, ...body }); optCache.clear();
    if (x.facts) return dialog(x.title, html`<dl class="facts">${x.facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`);
    if (x.message) toast(x.message); if (x.credentials) showLogin(x.credentials); if (x.print) window.open(x.print, '_blank'); done && done();
  };
  if (a.form) return formDialog(`${a.label}: ${r._label}`, a.form, a.name === 'fees.pay' ? { amount: r.balance, mode: 'UPI' } : {}, a.label, go);
  if (a.confirm && !await confirmBox(a.confirm, a.label)) return;
  await go({});
}
const canEditRow = (e, r) => e.edit && (!e.ownerEdit || r.owner_id === S.user.id) && (!e.editWhen || Object.entries(e.editWhen).every(([k, v]) => v.includes(r[k])));
function editRecord(e, r, done) {
  const allow = r ? e.editFields : e.createFields, fields = e.fields.filter(f => !f.ro && (!allow || allow.includes(f.name)));
  const init = r || Object.fromEntries(fields.filter(f => f.type === 'select' && !f.req).map(f => [f.name, f.opts[0]]).concat(fields.filter(f => f.type === 'date' && f.req && /^(date|visited_on|held_on|from_date|received_on)$/.test(f.name)).map(f => [f.name, isoDay(new Date())])));
  return formDialog(r ? `Edit ${r._label}` : `Add to ${e.label.toLowerCase()}`, fields, init, 'Save', async b => { await api(`e/${e.key}${r ? '/' + r.id : ''}`, { method: r ? 'PUT' : 'POST', body: b }); optCache.delete(e.key); toast('Saved.'); done(); });
}
function openRecord(e, r, done) {
  const acts = e.actions.filter(a => eligible(a, r));
  const d = dialog(r._label || e.label, html`<dl class="facts">${e.fields.map(f => html`<div class="${f.type === 'long' ? 'wide' : ''}"><dt>${f.label}</dt><dd>${show(f, r)}</dd></div>`)}</dl>`,
    html`${e.del && (!e.ownerEdit || r.owner_id === S.user.id) && html`<button class="danger" id="del">Delete</button>`}<span class="gap"></span>${acts.map((a, i) => html`<button data-a="${i}">${a.label}</button>`)}${canEditRow(e, r) && html`<button class="primary" id="ed">Edit</button>`}`);
  $$('[data-a]', d).forEach(b => b.onclick = guard(async () => { d.close(); await runAction(acts[b.dataset.a], r, done); }));
  if ($('#ed', d)) $('#ed', d).onclick = guard(async () => { d.close(); await editRecord(e, r, done); });
  if ($('#del', d)) $('#del', d).onclick = guard(async () => { if (!await confirmBox(`Delete "${r._label}"? This cannot be undone.`, 'Delete')) return; await api(`e/${e.key}/${r.id}`, { method: 'DELETE' }); optCache.delete(e.key); d.close(); toast('Deleted.'); done(); });
}
async function table(el, key, params) {
  const e = S.entities[key], st = { page: 1, q: '', sort: '', dir: 'asc', f: {} };
  for (const [k, v] of params) if (e.fields.some(f => f.name === k)) st.f[k] = v;
  const cols = e.fields.filter(f => f.type !== 'long' && f.type !== 'file').slice(0, 7), stf = e.fields.find(f => ['status', 'days'].includes(f.name)); if (stf && !cols.includes(stf)) cols[cols.length - 1] = stf;
  const filters = e.fields.filter(f => f.type === 'select').slice(0, 3), acts = e.actions.filter(a => a.name || a.self);
  put(el, html`<div class="tools"><input type="search" placeholder="Search ${e.label.toLowerCase()}" aria-label="Search ${e.label.toLowerCase()}">${filters.map(f => html`<select data-f="${f.name}" aria-label="${f.label}"><option value="">${f.label}: all</option>${f.opts.map(o => html`<option ${new Raw(st.f[f.name] === o ? 'selected' : '')}>${o}</option>`)}</select>`)}<span class="gap"></span>
    ${!e.selfOnly && html`<button data-x="csv">Export</button>`}${e.import && html`<button data-x="imp">Import</button>`}${e.create && html`<button class="primary" data-x="add">${e.selfOnly ? 'New request' : 'Add new'}</button>`}</div><div class="scroll"><table><thead><tr>${cols.map(f => html`<th class="${/num|money/.test(f.type) ? 'r' : ''}"><button data-s="${f.name}">${f.label}</button></th>`)}<th><span class="sr">Actions</span></th></tr></thead><tbody></tbody></table></div><div class="pager"></div>`);
  const qs = () => new URLSearchParams({ q: st.q, page: st.page, sort: st.sort, dir: st.dir, ...Object.fromEntries(Object.entries(st.f).filter(x => x[1]).map(([k, v]) => ['f_' + k, v])) });
  let turn = 0;
  const load = guard(async () => {
    const me = ++turn, d = await api(`e/${key}?${qs()}`); if (me !== turn) return;
    put($('tbody', el), d.rows.length ? d.rows.map((r, i) => { const a = acts.find(a => eligible(a, r)); return html`<tr data-i="${i}" tabindex="0">${cols.map((f, j) => html`<td data-l="${f.label}" class="${/num|money/.test(f.type) ? 'r' : ''}${j ? '' : ' main'}${/_no$|date|_on$|serial|day/.test(f.name) ? ' nb' : ''}">${show(f, r)}</td>`)}<td class="act">${a && html`<button class="small" data-row="${i}">${a.label}</button>`}</td></tr>`; }) : html`<tr class="empty"><td colspan="${cols.length + 1}">${st.q || Object.values(st.f).some(Boolean) ? 'Nothing matches this search.' : e.create ? 'Nothing here yet. Add the first one with the button above.' : 'Nothing here yet.'}</td></tr>`);
    $$('tr[data-i]', el).forEach(t => { const r = d.rows[t.dataset.i]; t.onclick = x => { if (x.target.closest('a')) return; const b = x.target.closest('[data-row]'); if (b) guard(runAction)(acts.find(a => eligible(a, r)), r, load); else openRecord(e, r, load); }; t.onkeydown = x => { if (x.key === 'Enter' && x.target === t) openRecord(e, r, load); }; });
    $$('th button', el).forEach(b => b.closest('th').setAttribute('aria-sort', st.sort === b.dataset.s ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none'));
    const n = Math.ceil(d.total / d.size) || 1;
    put($('.pager', el), html`<span>${num(d.total)} ${d.total === 1 ? 'record' : 'records'}</span>${n > 1 && html`<button data-p="-1" ${new Raw(st.page < 2 ? 'disabled' : '')}>Previous</button><span>Page ${st.page} of ${n}</span><button data-p="1" ${new Raw(st.page >= n ? 'disabled' : '')}>Next</button>`}`);
    $$('[data-p]', el).forEach(b => b.onclick = () => { st.page += +b.dataset.p; load(); });
  });
  let t; $('input[type=search]', el).oninput = x => { clearTimeout(t); t = setTimeout(() => { st.q = x.target.value; st.page = 1; load(); }, 250); };
  $$('[data-f]', el).forEach(s => s.onchange = () => { st.f[s.dataset.f] = s.value; st.page = 1; load(); });
  $$('[data-s]', el).forEach(b => b.onclick = () => { st.dir = st.sort === b.dataset.s && st.dir === 'asc' ? 'desc' : 'asc'; st.sort = b.dataset.s; load(); });
  $$('[data-x]', el).forEach(b => b.onclick = guard(async () => { if (b.dataset.x === 'csv') location.href = `/api/e/${key}.csv?${qs()}`; else if (b.dataset.x === 'add') await editRecord(e, null, load); else importDialog(e, load); }));
  await load();
}
function parseCsv(t) {
  const rows = [[]]; let c = '', q = false; t = t.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { rows.at(-1).push(c); c = ''; } else if (ch === '\n') { rows.at(-1).push(c.replace(/\r$/, '')); c = ''; rows.push([]); } else c += ch; }
  rows.at(-1).push(c.replace(/\r$/, '')); const [head, ...body] = rows.filter(r => r.some(x => x.trim())); if (!head) return [];
  return body.map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}
function importDialog(e, done) {
  const f = e.fields.filter(f => !f.ro && f.type !== 'file');
  const d = dialog(`Import ${e.label.toLowerCase()}`, html`<p>Choose a CSV file whose first row holds these column names. Dates use YYYY-MM-DD. Linked records are matched by code, roll number or name. If any row has a problem, nothing is imported.</p><p class="cols">${f.map(x => html`<code>${x.label}${x.req ? ' *' : ''}</code> `)}</p><p><a download="${e.key}-template.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(f.map(x => x.label).join(','))}">Download a blank template</a></p><input type="file" accept=".csv" aria-label="CSV file"><p class="err" role="alert" hidden></p>`, html`<button data-close>Cancel</button><button class="primary" id="go">Import</button>`);
  $('#go', d).onclick = async () => { try { const file = $('input', d).files[0]; if (!file) throw new Error('Choose a file first.'); const r = await api(`e/${e.key}/import`, { method: 'POST', body: { rows: parseCsv(await file.text()) } }); optCache.clear(); toast(r.message); d.close(); done(); } catch (x) { const p = $('.err', d); p.hidden = false; p.textContent = x.message; } };
}

/* ---------- Charts: one series each, so no legend; every value is labelled or in a tooltip ---------- */
const bars = (rows, fmt = num) => { const m = Math.max(...rows.map(r => r.value), 0) || 1; return rows.length ? html`<div class="bars">${rows.map(r => html`<div class="bar" title="${r.label}: ${fmt(r.value)}"><span>${r.label}</span><div><i style="width:${(r.value / m * 100).toFixed(1)}%"></i></div><b>${fmt(r.value)}</b></div>`)}</div>` : html`<p class="nil">No data yet.</p>`; };
const columns = (rows, fmt = num) => { const m = Math.max(...rows.map(r => r.value), 0) || 1; return rows.length ? html`<div class="columns">${rows.map(r => html`<div title="${r.label}: ${fmt(r.value)}"><b>${fmt(r.value)}</b><i style="height:${Math.max(1, r.value / m * 120).toFixed(0)}px"></i><span>${r.label}</span></div>`)}</div>` : html`<p class="nil">No data yet.</p>`; };
function line(el, rows, unit = '%') {
  if (rows.length < 2) return put(el, html`<p class="nil">Not enough data yet.</p>`);
  const W = 640, H = 190, L = 40, B = 24, v = rows.map(r => r.value), lo = Math.floor(Math.min(...v) / 10) * 10, hi = Math.min(100, Math.ceil(Math.max(...v) / 10) * 10) || 100, X = i => L + i * (W - L - 14) / (rows.length - 1), Y = n => 10 + (hi - n) / ((hi - lo) || 1) * (H - B - 14), ticks = [lo, (lo + hi) / 2, hi];
  put(el, html`<div class="line"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="From ${fdate(rows[0].label)} to ${fdate(rows.at(-1).label)}; latest ${v.at(-1)}${unit}">${ticks.map(t => html`<line x1="${L}" x2="${W}" y1="${Y(t)}" y2="${Y(t)}" class="gl"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}${unit}</text>`)}<polyline points="${rows.map((r, i) => X(i).toFixed(1) + ',' + Y(r.value).toFixed(1)).join(' ')}"/><line class="ch" y1="10" y2="${H - B}" hidden/><circle r="5" cx="${X(rows.length - 1)}" cy="${Y(v.at(-1))}"/><text x="${L}" y="${H - 4}">${fdate(rows[0].label)}</text><text x="${W}" y="${H - 4}" text-anchor="end">${fdate(rows.at(-1).label)}</text></svg><div class="tip">${fdate(rows.at(-1).label)}: <b>${v.at(-1)}${unit}</b></div></div>`);
  const svg = $('svg', el), dot = $('circle', el), ch = $('.ch', el);
  svg.onpointermove = e => { const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(rows.length - 1, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - 14) * (rows.length - 1)))); dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(v[i])); ch.removeAttribute('hidden'); ch.setAttribute('x1', X(i)); ch.setAttribute('x2', X(i)); put($('.tip', el), html`${fdate(rows[i].label)}: <b>${v[i]}${unit}</b>`); };
}

/* ---------- Shell & routing ---------- */
const LOGO = new Raw('<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#e5a11b"/><path d="M9 11l11 19 11-19" fill="none" stroke="#16302b" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="11.5" r="3.2" fill="#16302b"/></svg>');
const href = (m, tab) => `#/m/${m}/${tab}`;
const firstTab = m => (m.views[0] || {}).id || m.entities[0];
const tabsOf = m => [...m.views.map(v => [v.id, v.label]), ...m.entities.map(k => [k, S.entities[k].label])];
const mod = id => S.modules.find(m => m.id === id);
const homeHref = () => S.user.kind === 'student' ? href('studentportal', 'student') : S.user.kind === 'applicant' ? href('applicantportal', 'applicant') : S.user.role === 'faculty' ? href('facultyportal', 'faculty') : '#/home';
function shell() {
  const mob = [[homeHref(), 'Home'], mod('timetable') && [href('timetable', 'grid'), 'Timetable'], S.user.kind === 'student' ? [href('exams', 'marksheet'), 'Results'] : mod('attendance') && S.user.kind === 'employee' ? [href('attendance', firstTab(mod('attendance'))), 'Attendance'] : null, mod('messaging') && [href('messaging', 'inbox'), 'Inbox']].filter(Boolean);
  put($('#app'), html`<a class="skip" href="#main">Skip to content</a><aside id="side"><a class="brand" href="${homeHref()}">${LOGO}<span><b>Vidyenzo</b><small>by Kenzo Infosystems</small></span></a><input type="search" id="find" placeholder="Find a module" aria-label="Find a module"><nav aria-label="Modules"><a href="${homeHref()}" class="top">Home</a>${S.modules.length > 6 && html`<a href="#/modules" class="top">All modules</a>`}${S.groups.map(g => { const ms = S.modules.filter(m => m.group === g); return ms.length ? html`<details><summary>${g}</summary>${ms.map(m => html`<a href="${href(m.id, firstTab(m))}" data-m="${m.id}">${m.name.replace(/ Management$/, '').replace(' (Koha)', '')}</a>`)}</details>` : ''; })}</nav></aside>
  <div id="col"><header id="bar"><button class="icon" id="menu" aria-label="Open menu">☰</button><span class="inst">${S.institute}</span><span class="gap"></span>${mod('messaging') && html`<a class="bell" href="${href('messaging', 'inbox')}">Inbox${S.unread > 0 && html` <b>${S.unread}</b>`}</a>`}<details class="me"><summary>${S.user.name}</summary><div><small>${S.user.roleName}<br>${S.user.username}</small><button id="pw">Change password</button><button id="out">Sign out</button></div></details></header><main id="main" tabindex="-1"></main></div><nav id="tabs" aria-label="Quick links">${mob.map(([h, l]) => html`<a href="${h}">${l}</a>`)}<button id="more">Menu</button></nav>`);
  const toggle = () => document.body.classList.toggle('nav'); $('#menu').onclick = $('#more').onclick = toggle;
  $('#side').onclick = e => { if (e.target.closest('a')) document.body.classList.remove('nav'); }; $('#col').addEventListener('click', e => { if (document.body.classList.contains('nav') && !e.target.closest('#menu')) document.body.classList.remove('nav'); });
  $('#find').oninput = e => { const t = e.target.value.toLowerCase(); $$('#side details').forEach(d => { let n = 0; $$('a', d).forEach(a => { a.hidden = !mod(a.dataset.m).name.toLowerCase().includes(t); n += !a.hidden; }); d.hidden = !n; if (t) d.open = true; }); };
  $('#find').onkeydown = e => { if (e.key === 'Enter') { const a = $$('#side details:not([hidden]) a').find(a => !a.hidden); if (a) a.click(); } };
  $('#out').onclick = guard(async () => { await api('logout', { method: 'POST' }); S = null; optCache.clear(); location.hash = ''; signIn(); }); $('#pw').onclick = () => changePassword();
}
async function route() {
  if (!S) return;
  const [p, q] = (location.hash.slice(1) || '/').split('?'), [, a, b, c] = p.split('/'), params = new URLSearchParams(q);
  if (a !== 'm' && a !== 'modules' && a !== 'home' || (a === 'home' && homeHref() !== '#/home')) return void location.replace(homeHref());
  const el = document.createElement('div'); let title = 'Home', render;
  if (a === 'home') render = () => V.home(el); else if (a === 'modules') { title = 'All modules'; render = () => V.modules(el); }
  else {
    const m = mod(b); if (!m) { title = 'Not available'; render = () => put(el, html`<h1>Not available</h1><p>Your role does not include this module. <a href="${homeHref()}">Go to your home page</a>.</p>`); }
    else { const tabs = tabsOf(m), tab = tabs.some(t => t[0] === c) ? c : firstTab(m); title = m.name; put(el, html`<div class="head"><h1>${m.name}</h1><p>${m.desc}</p></div>${tabs.length > 1 && html`<div class="tabs">${tabs.map(([id, l]) => html`<a href="${href(m.id, id)}" ${new Raw(id === tab ? 'aria-current="page"' : '')}>${l}</a>`)}</div>`}<section></section>`); render = () => { const s = $('section', el); return m.views.some(v => v.id === tab) ? V[tab](s, params) : table(s, tab, params); }; }
  }
  document.title = `${title} · Vidyenzo`; $$('#side nav a').forEach(x => { const on = x.dataset.m ? a === 'm' && x.dataset.m === b : !x.dataset.m && x.getAttribute('href') === location.hash; x.toggleAttribute('aria-current', on); if (on && x.closest('details')) x.closest('details').open = true; }); $$('#tabs a').forEach(x => x.toggleAttribute('aria-current', x.getAttribute('href') === location.hash));
  const main = $('#main'); main.replaceChildren(el); scrollTo(0, 0);
  try { await render(); } catch (e) { if (S && el.isConnected) { const s = $('section', el) || el; const x = document.createElement('p'); x.className = 'err'; x.textContent = e.message; s.append(x); } }
}
addEventListener('hashchange', route);

/* ---------- Sign in, apply, password ---------- */
/* ---------- Sign in with OTP, then MPIN (or a new MPIN) ---------- */
let otpWho = { contact: '', token: '' };
const PAD = [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '<'];
function authShell(inner) {
  put($('#app'), html`<div class="otp-gate"><div class="otp-band"><p class="otp-title">Login for the best experience</p></div><section class="otp-card">${LOGO}${inner}</section></div>`);
}
const setErr = msg => { const p = $('#app .otp-err'); if (!p) return; p.hidden = !msg; p.textContent = msg || ''; };
const sendCode = () => api('otp/send', { method: 'POST', body: { contact: otpWho.contact } });

function askContact(mode = 'mail') {
  const isMail = mode === 'mail';
  authShell(html`<h2>Enter your ${isMail ? 'Email-ID' : 'Mobile No.'}</h2><p class="otp-sub">We will send you the 6 digit verification code</p>
    <form id="oc" class="otp-form"><input id="ocv" class="otp-input" type="${isMail ? 'email' : 'tel'}" autocomplete="${isMail ? 'email' : 'tel'}" placeholder="${isMail ? 'Email' : 'Mobile number'}" required><p class="otp-err" hidden></p><button class="otp-btn" type="submit">Continue</button></form>
    <p class="otp-links"><button class="linkish" id="ocswap" type="button">${isMail ? 'Use Mobile No.' : 'Use Email-ID'}</button></p>
    <p class="otp-links"><button class="linkish" id="ocpw" type="button">Sign in with password instead</button></p>`);
  $('#ocswap').onclick = () => askContact(isMail ? 'phone' : 'mail');
  $('#ocpw').onclick = () => signInPassword();
  $('#oc').onsubmit = async e => {
    e.preventDefault(); otpWho.contact = $('#ocv').value.trim(); setErr('');
    try { askCode(await sendCode()); } catch (x) { setErr(x.message); }
  };
}

function askCode(sent, reset = false) {
  authShell(html`<h2>Enter verification code</h2><p class="otp-sub">Sent to ${otpWho.contact}. Enter the 6 digit code.</p>
    <form id="ov" class="otp-form"><input id="ovc" class="otp-input code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" required><p class="otp-err" hidden></p>${sent.dev_code && html`<p class="otp-dev">Demo code: <b>${sent.dev_code}</b></p>`}<button class="otp-btn" type="submit">Verify</button></form>
    <p class="otp-links"><button class="linkish" id="ovresend" type="button">Resend code</button> · <button class="linkish" id="ovchange" type="button">Change</button></p>`);
  $('#ovchange').onclick = () => askContact();
  $('#ovresend').onclick = async () => { try { askCode(await sendCode(), reset); setErr('Code sent again.'); } catch (x) { setErr(x.message); } };
  $('#ov').onsubmit = async e => {
    e.preventDefault(); setErr('');
    try {
      const r = await api('otp/verify', { method: 'POST', body: { contact: otpWho.contact, code: $('#ovc').value, reset } });
      otpWho.token = r.token; otpWho.fingerprint = !!r.fingerprint;
      if (isDesktop()) return r.totp ? askAuthCode() : setupAuthenticator();
      r.mpin ? askMpin() : createMpin();
    } catch (x) { setErr(x.message); }
  };
}

// Shared 4-digit keypad. onDone gets the digits once four are entered.
function pinScreen(title, sub, extra, onDone) {
  let entry = '';
  const paint = () => $$('#dots i').forEach((d, i) => d.classList.toggle('on', i < entry.length));
  authShell(html`<h2>${title}</h2><p class="otp-sub">${sub}</p>
    <div class="dots" id="dots"><i></i><i></i><i></i><i></i></div><p class="otp-err" hidden></p>
    <div class="keypad" id="pad">${PAD.map(k => k === '' ? html`<span></span>` : html`<button class="key" type="button" data-k="${k}" aria-label="${k === '<' ? 'Delete' : k}">${k === '<' ? '⌫' : k}</button>`)}</div>
    ${extra}`);
  $('#pad').onclick = async e => {
    const b = e.target.closest('.key'); if (!b) return;
    const k = b.dataset.k;
    if (k === '<') entry = entry.slice(0, -1); else if (entry.length < 4) entry += k;
    paint();
    if (entry.length === 4) {
      const pin = entry; entry = ''; paint();
      try { await onDone(pin); } catch (x) { setErr(x.message); }
    }
  };
}

function askMpin() {
  pinScreen('Enter MPIN', 'Enter your MPIN to continue securely',
    html`${fingerprintReady() && otpWho.fingerprint && html`<p class="otp-links"><button class="otp-btn" id="fp" type="button">Use fingerprint</button></p>`}<p class="otp-links"><button class="linkish" id="fm" type="button">Forgot MPIN?</button></p><p class="otp-links"><button class="linkish" id="fo" type="button">Sign in with OTP instead</button></p>`,
    async pin => {
      await api('mpin/login', { method: 'POST', body: { token: otpWho.token, mpin: pin } });
      await afterMpin();
    });
  $('#fo').onclick = () => askContact();
  if ($('#fp')) $('#fp').onclick = () => signInFingerprint().catch(x => setErr(x.name === 'NotAllowedError' ? 'Fingerprint was cancelled. Use MPIN instead.' : x.message));
  $('#fm').onclick = async () => { try { askCode(await sendCode(), true); } catch (x) { setErr(x.message); } };
}

function createMpin(first) {
  pinScreen(first ? 'Confirm your MPIN' : 'Create your MPIN', first ? 'Enter the same MPIN again' : 'Choose a 4 digit MPIN for quick sign in', '', async pin => {
    if (!first) return createMpin(pin);
    if (pin !== first) { createMpin(); throw new Error('The MPINs do not match. Start again.'); }
    await api('mpin/set', { method: 'POST', body: { token: otpWho.token, mpin: pin } });
    await afterMpin();
  });
}

/* ---------- Laptop sign-in: Google Authenticator code (phones keep MPIN and fingerprint) ---------- */
const isDesktop = () => matchMedia('(min-width: 900px) and (pointer: fine)').matches;

function authCodeForm(btnText) {
  return html`<form id="ac" class="otp-form"><input id="acv" class="otp-input code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" required><p class="otp-err" hidden></p><button class="otp-btn" type="submit">${btnText}</button></form>`;
}

function askAuthCode() {
  authShell(html`<h2>Enter authenticator code</h2><p class="otp-sub">Open Google Authenticator and enter the 6 digit code for Vidyenzo.</p>
    ${authCodeForm('Sign in')}
    <p class="otp-links"><button class="linkish" id="acresend" type="button">Resend email code</button> · <button class="linkish" id="acchange" type="button">Change</button></p>`);
  wireAuthCode(async code => { await api('totp/login', { method: 'POST', body: { token: otpWho.token, code } }); });
  $('#acresend').onclick = async () => { try { askCode(await sendCode()); } catch (x) { setErr(x.message); } };
  $('#acchange').onclick = () => askContact();
}

async function setupAuthenticator() {
  let s;
  try { s = await api('totp/setup', { method: 'POST', body: { token: otpWho.token } }); }
  catch (x) { authShell(html`<h2>Could not start setup</h2><p class="otp-err">${x.message}</p><p class="otp-links"><button class="linkish" id="acchange" type="button">Start again</button></p>`); $('#acchange').onclick = () => askContact(); return; }
  authShell(html`<h2>Set up Google Authenticator</h2><p class="otp-sub">Open Google Authenticator (or Microsoft Authenticator, FreeOTP), tap + and scan this code.</p>
    <div class="qr-box"><img src="${s.qr}" alt="QR code for your authenticator app" width="220" height="220"></div>
    <details class="otp-manual"><summary>Unable to scan?</summary><p class="otp-sub">Enter this key in the app: <b class="mono">${s.secret}</b></p></details>
    ${authCodeForm('Verify and sign in')}
    <p class="otp-links"><button class="linkish" id="acresend" type="button">Resend email code</button> · <button class="linkish" id="acchange" type="button">Change</button></p>`);
  wireAuthCode(async code => { await api('totp/confirm', { method: 'POST', body: { token: otpWho.token, code } }); });
  $('#acresend').onclick = async () => { try { askCode(await sendCode()); } catch (x) { setErr(x.message); } };
  $('#acchange').onclick = () => askContact();
}

function wireAuthCode(send) {
  $('#ac').onsubmit = async e => {
    e.preventDefault(); setErr('');
    try { await send($('#acv').value.trim()); location.hash = ''; await start(); }
    catch (x) { setErr(x.message); }
  };
}

/* ---------- Fingerprint (passkey) sign-in ---------- */
// Options from the server carry base64url strings; the browser API wants ArrayBuffers.
const fromB64u = t => { const p = t.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(p + '='.repeat((4 - p.length % 4) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)).buffer; };
const toB64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fingerprintReady = () => !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);
const credList = list => (list || []).map(c => ({ type: 'public-key', id: fromB64u(c.id), transports: c.transports }));

async function afterMpin() {
  if (!otpWho.fingerprint && fingerprintReady()) return offerFingerprint();
  location.hash = ''; await start();
}

function offerFingerprint() {
  authShell(html`<h2>Use fingerprint next time?</h2><p class="otp-sub">Sign in on this phone with your fingerprint or face instead of MPIN. The fingerprint stays on this phone.</p>
    <div class="otp-form"><button class="otp-btn" id="fpyes" type="button">Yes, set up</button><p class="otp-err" hidden></p></div>
    <p class="otp-links"><button class="linkish" id="fpno" type="button">Not now</button></p>`);
  const done = async () => { location.hash = ''; await start(); };
  $('#fpno').onclick = done;
  $('#fpyes').onclick = async () => {
    setErr('');
    try { await registerFingerprint(); await done(); }
    catch (x) { if (x.name === 'NotAllowedError') return done(); setErr(x.message || 'Could not set up fingerprint on this phone.'); }
  };
}

async function registerFingerprint() {
  const o = await api('webauthn/register/options', { method: 'POST', body: {} });
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: fromB64u(o.challenge), rp: o.rp,
    user: { id: fromB64u(o.user.id), name: o.user.name, displayName: o.user.displayName },
    pubKeyCredParams: o.pubKeyCredParams, timeout: o.timeout, attestation: o.attestation,
    excludeCredentials: credList(o.excludeCredentials), authenticatorSelection: o.authenticatorSelection,
  } });
  await api('webauthn/register/verify', { method: 'POST', body: { response: {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: { clientDataJSON: toB64u(cred.response.clientDataJSON), attestationObject: toB64u(cred.response.attestationObject),
      transports: cred.response.getTransports ? cred.response.getTransports() : [] },
  } } });
}

async function signInFingerprint() {
  const o = await api('webauthn/login/options', { method: 'POST', body: { token: otpWho.token } });
  const cred = await navigator.credentials.get({ publicKey: {
    challenge: fromB64u(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: 'required',
    allowCredentials: credList(o.allowCredentials),
  } });
  await api('webauthn/login/verify', { method: 'POST', body: { token: otpWho.token, response: {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: { clientDataJSON: toB64u(cred.response.clientDataJSON), authenticatorData: toB64u(cred.response.authenticatorData),
      signature: toB64u(cred.response.signature), userHandle: cred.response.userHandle ? toB64u(cred.response.userHandle) : undefined },
  } } });
  location.hash = ''; await start();
}

async function signIn() { askContact(); }

async function signInPassword() {
  const i = await api('public/info').catch(() => ({ programs: [] })); document.title = 'Sign in · Vidyenzo'; document.body.classList.remove('nav');
  const demo = { admin: 'Administrator', principal: 'Principal', registrar: 'Registrar', accounts: 'Accounts', faculty: 'Faculty', hr: 'HR', librarian: 'Librarian', warden: 'Warden', medical: 'Medical', placement: 'Placement', frontdesk: 'Front desk', student: 'Student', applicant: 'Applicant' };
  put($('#app'), html`<div class="gate"><section class="board">${LOGO}<h1>Vidyenzo</h1><p>One place to run ${i.institute || 'your institute'}, from the first enquiry to the alumni network.</p><small>Developed by Kenzo Infosystems Private Limited</small></section><section class="door"><form id="in"><h2>Sign in</h2><div class="field"><label for="u">Username</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required></div><div class="field"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div><p class="err" role="alert" hidden></p><button class="primary">Sign in</button><p class="hint">Students use their roll number. Staff use their email. Forgotten passwords are reset by the administrator.</p></form>
  ${i.open && html`<p class="apply"><button id="apply">Apply for admission</button></p>`}${i.demo && html`<div class="demo"><h3>Try the demo as</h3>${Object.entries(demo).map(([k, l]) => html`<button class="small" data-d="${k}">${l}</button>`)}</div>`}</section></div>`);
  $('#in').onsubmit = async e => { e.preventDefault(); try { await api('login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); await start(); } catch (x) { const p = $('.err'); p.hidden = false; p.textContent = x.message; } };
  $$('[data-d]').forEach(b => b.onclick = guard(async () => { await api('demo-login', { method: 'POST', body: { role: b.dataset.d } }); location.hash = ''; await start(); }));
  if ($('#apply')) $('#apply').onclick = () => applyForm(i);
  $('#in').insertAdjacentHTML('afterend', '<p class="otp-links"><button class="linkish" id="pwotp" type="button">Sign in with OTP instead</button></p>');
  $('#pwotp').onclick = () => askContact();
}
function applyForm(i) {
  const o = (l) => l.map(x => html`<option>${x}</option>`), fld = (n, l, t = 'text', r = 1) => html`<div class="field"><label for="a_${n}">${l}${r && html`<i> *</i>`}</label><input id="a_${n}" name="${n}" type="${t}" ${new Raw(r ? 'required' : '')} ${new Raw(t === 'number' ? 'min="0" max="100" step="any"' : t === 'password' ? 'minlength="10" autocomplete="new-password"' : '')}></div>`;
  const d = dialog(`Apply to ${i.institute}`, html`<form id="ap" class="grid">${fld('name', 'Full name')}${fld('email', 'Email', 'email')}${fld('phone', 'Phone', 'tel')}${fld('dob', 'Date of birth', 'date')}<div class="field"><label for="a_p">Program<i> *</i></label><select id="a_p" name="program_id" required><option value="">Choose…</option>${i.programs.map(p => html`<option value="${p.id}">${p.label}</option>`)}</select></div>${fld('last_score', 'Previous score (%)', 'number', 0)}<div class="field"><label for="a_g">Gender</label><select id="a_g" name="gender"><option value="">Choose…</option>${o(['Female', 'Male', 'Other', 'Prefer not to say'])}</select></div><div class="field"><label for="a_c">Category</label><select id="a_c" name="category">${o(['General', 'OBC', 'SC', 'ST', 'EWS'])}</select></div>${fld('guardian_name', 'Guardian name', 'text', 0)}${fld('password', 'Choose a password (10+ characters)', 'password')}<div class="field wide"><label for="a_ad">Address</label><textarea id="a_ad" name="address" rows="2"></textarea></div><p class="err wide" role="alert" hidden></p></form>`, html`<button data-close>Cancel</button><button class="primary" type="submit" form="ap">Submit application</button>`);
  $('#ap', d).onsubmit = async e => { e.preventDefault(); try { const r = await api('public/apply', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); d.close(); await start(); toast(`Application ${r.app_no} submitted.`); } catch (x) { const p = $('.err', d); p.hidden = false; p.textContent = x.message; } };
}
function changePassword(forced) {
  const d = dialog(forced ? 'Choose your own password' : 'Change password', html`<form id="cp" class="stack">${[['current', forced ? 'One-time password' : 'Current password', 'current-password'], ['password', 'New password (10+ characters)', 'new-password'], ['again', 'New password again', 'new-password']].map(([n, l, a]) => html`<div class="field"><label for="c_${n}">${l}</label><input id="c_${n}" name="${n}" type="password" autocomplete="${a}" required></div>`)}<p class="err" role="alert" hidden></p></form>`, html`<button class="primary" type="submit" form="cp">Save password</button>`);
  if (forced) { d.addEventListener('cancel', e => e.preventDefault()); $('[data-close]', d).remove(); }
  $('#cp', d).onsubmit = async e => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); try { if (b.password !== b.again) throw new Error('The new passwords do not match.'); await api('password', { method: 'POST', body: b }); d.close(); toast('Password changed.'); if (forced) await start(); } catch (x) { const p = $('.err', d); p.hidden = false; p.textContent = x.message; } };
}
async function start() { S = await api('boot'); optCache.clear(); shell(); if (S.user.mustChange) { put($('#main'), ''); return changePassword(true); } await route(); }

/* "Install the app" banner. Android and desktop Chrome give us a real install prompt; iPhone can only be told how to add it. */
let installEvent = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; showInstallBanner(); });
addEventListener('appinstalled', () => { installEvent = null; hideInstallBanner(); });
function hideInstallBanner() { const b = document.getElementById('install'); if (b) b.remove(); }
function showInstallBanner() {
  if (isStandalone() || localStorage.getItem('vz-install-dismissed') || document.getElementById('install')) return;
  if (!installEvent && !isIphone()) return;
  const b = document.createElement('div');
  b.id = 'install'; b.className = 'install'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Install the app');
  b.innerHTML = '<div><strong>Get the Vidyenzo app</strong><span>' + (installEvent ? 'Install it on your phone for quick sign in.' : 'Tap Share, then "Add to Home Screen".') + '</span></div>' +
    '<div class="install-actions">' + (installEvent ? '<button type="button" class="primary" id="install-go">Install</button>' : '') + '<button type="button" id="install-no" aria-label="Close">Not now</button></div>';
  document.body.appendChild(b);
  document.getElementById('install-no').onclick = () => { localStorage.setItem('vz-install-dismissed', '1'); hideInstallBanner(); };
  if (installEvent) document.getElementById('install-go').onclick = async () => { const e = installEvent; installEvent = null; e.prompt(); const choice = await e.userChoice; if (choice.outcome === 'accepted') hideInstallBanner(); else hideInstallBanner(); };
}
addEventListener('load', () => { if (isIphone()) showInstallBanner(); });
addEventListener('DOMContentLoaded', async () => { try { await start(); } catch { S = null; await signIn(); } if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); });
