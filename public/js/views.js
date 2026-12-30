'use strict';
/* Purpose-built screens. Each receives its container and the URL parameters. */
const V = {};
const panel = (title, body, cls = '') => html`<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`;
const listOr = (rows, f, none) => rows.length ? html`<ul class="list">${rows.map(f)}</ul>` : html`<p class="nil">${none}</p>`;
const grid = (heads, rows, none = 'Nothing to show yet.') => html`<div class="scroll"><table class="plain"><thead><tr>${heads.map(h => html`<th class="${h[0] === '#' ? 'r' : ''}">${h.replace(/^#/, '')}</th>`)}</tr></thead><tbody>${rows.length ? rows.map(r => html`<tr>${r.map((c, i) => html`<td data-l="${heads[i].replace(/^#/, '')}" class="${heads[i][0] === '#' ? 'r' : ''}${i ? '' : ' main'}">${c}</td>`)}</tr>`) : html`<tr class="empty"><td colspan="${heads.length}">${none}</td></tr>`}</tbody></table></div>`;
/** Renders a one-row filter form and calls onGo with its values, straight away when `auto` values are complete */
async function ask(el, fields, label, onGo, init = {}) {
  put(el, html`<form class="ask">${await Promise.all(fields.map(f => control(f, init[f.name])))}<button class="primary">${label}</button></form><div class="out"></div>`);
  const form = $('form', el), out = $('.out', el), go = guard(async () => { await onGo(out, await readForm(form, fields)); });
  form.onsubmit = e => { e.preventDefault(); go(); }; if (fields.every(f => !f.req || init[f.name])) await go();
}
const F = (name, label, type, x = {}) => ({ name, label, type, req: 1, ...x });

/* ---------- Home ---------- */
V.home = async el => {
  const d = await act('dashboard'), hr = new Date().getHours();
  put(el, html`<div class="head"><h1>Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, ${S.user.name.split(' ')[0]}</h1><p>${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
  ${d.kpis.length > 0 && html`<div class="kpis">${d.kpis.map(k => html`<a href="${k.link}"><span>${k.label}</span><b>${k.unit === '₹' ? compact(k.value) : num(k.value)}</b></a>`)}</div>`}
  <div class="cols2">${panel('Waiting for action', listOr(d.queue, q => html`<li><a href="${q.link}"><span>${q.label}</span><b>${num(q.n)}</b></a></li>`, 'You are all caught up.'))}
  ${panel('Coming up', listOr(d.calendar, c => html`<li><span>${c.title}</span><small>${c.kind} · ${fdate(c.starts_on)}</small></li>`, 'No upcoming entries.'))}
  ${d.attendance && panel('Attendance, last 14 teaching days', html`<div id="att"></div>`)}${d.tasks.length > 0 && panel('My tasks', listOr(d.tasks, t => html`<li><a href="#/m/tasks/board"><span>${t.title}</span><small>${t.due_on ? 'Due ' + fdate(t.due_on) : ''}</small></a></li>`, ''))}</div>`);
  if (d.attendance) line($('#att', el), d.attendance);
};
V.modules = async el => put(el, html`<div class="head"><h1>All modules</h1><p>${S.modules.length} available to you</p></div>${S.groups.map(g => { const m = S.modules.filter(m => m.group === g); return m.length ? html`<h2 class="grp">${g}</h2><div class="mods">${m.map(m => html`<a href="${href(m.id, firstTab(m))}"><b>${m.name}</b><span>${m.desc}</span></a>`)}</div>` : ''; })}`);
V.charts = async el => {
  await ask(el, [F('program_id', 'Program', 'ref', { ref: 'programs', req: 0, none: 'All programs' })], 'Apply', async (out, b) => {
    const d = await act('analytics', b);
    put(out, html`<div class="cols2">${panel('Admissions funnel', bars(d.funnel))}${panel('Where enquiries come from', bars(d.sources))}${panel('Active students by program', bars(d.programs))}${panel('Fees collected each month', columns(d.collections.map(r => ({ label: new Date(r.label + '-15').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), value: r.value })), compact))}${panel('Fees outstanding by program', bars(d.dues, compact))}${panel('Lowest attendance by course', bars(d.attendance, v => v + '%'))}${panel('Course grades awarded', columns(d.grades))}${panel('Placement applications by stage', bars(d.placements))}</div>`);
  });
};

/* ---------- Setup & users ---------- */
V.settings = async el => {
  const v = await act('settings.get'), sec = [['Institute', [['institute_name', 'Name'], ['institute_address', 'Address'], ['institute_phone', 'Phone'], ['institute_email', 'Email']]], ['Rules', [['attendance_min', 'Minimum attendance (%)', 'num'], ['loan_days', 'Library loan period (days)', 'num'], ['loan_limit', 'Books per student', 'num'], ['fine_per_day', 'Library fine per day (₹)', 'num'], ['co_target', 'CO attainment target (%)', 'num']]], ['Koha library', [['koha_url', 'Koha staff address'], ['koha_user', 'API user'], ['koha_password', 'API password', 'password']]], ['Email & SMS gateway', [['gateway_url', 'Gateway address'], ['gateway_token', 'Access token', 'password']]]];
  const all = sec.flatMap(s => s[1]).map(([name, label, type = 'text']) => ({ name, label, type })), can = S.user.role === 'admin';
  put(el, html`<form>${await Promise.all(sec.map(async ([t, f]) => panel(t, html`<div class="grid">${await Promise.all(f.map(([n]) => control(all.find(x => x.name === n), v[n])))}</div>`)))}${panel('Admissions', html`<label class="check"><input type="checkbox" name="admissions_open" ${new Raw(v.admissions_open === '1' ? 'checked' : '')}> Accept online applications</label>`)}${can ? html`<button class="primary">Save settings</button>` : html`<p class="hint">Only an administrator can change these.</p>`}</form>`);
  $('form', el).onsubmit = guard(async e => { e.preventDefault(); const b = await readForm(e.target, all); for (const k in b) b[k] ??= ''; b.admissions_open = e.target.elements.admissions_open.checked ? '1' : '0'; toast((await act('settings.set', b)).message); });
};
V.roles = async el => {
  const d = await act('roles.get'), roles = Object.entries(d.roles).filter(([k]) => !['admin', 'student', 'applicant'].includes(k)), lv = (r, m) => (d.perms.find(p => p.role === r && p.module === m) || {}).level || 0;
  put(el, html`<p class="hint">Changes save at once. Administrators can manage everything. Students and applicants only ever see their own records.</p><div class="scroll"><table class="plain matrix"><thead><tr><th>Module</th>${roles.map(([, l]) => html`<th>${l}</th>`)}</tr></thead><tbody>${d.modules.map(m => html`<tr><td>${m.name}</td>${roles.map(([k, l]) => html`<td><select data-r="${k}" data-m="${m.id}" aria-label="${l}: ${m.name}">${['–', 'View', 'Manage'].map((x, i) => html`<option value="${i}" ${new Raw(lv(k, m.id) === i ? 'selected' : '')}>${x}</option>`)}</select></td>`)}</tr>`)}</tbody></table></div>`);
  $$('select', el).forEach(s => { s.dataset.v = s.value; s.onchange = async () => { try { await act('roles.set', { role: s.dataset.r, module: s.dataset.m, level: +s.value }); s.dataset.v = s.value; toast('Permission saved.'); } catch (e) { s.value = s.dataset.v; toast(e.message, true); } }; });
};

/* ---------- Calendar & timetable ---------- */
V.month = async (el, q) => {
  const cur = /^\d{4}-\d{2}$/.test(q.get('m') || '') ? q.get('m') : isoDay(new Date()).slice(0, 7), [y, m] = cur.split('-').map(Number), d = await act('calendar.month', { month: cur });
  const shift = n => { const x = new Date(y, m - 1 + n, 1); return `#/m/calendar/month?m=${isoDay(x).slice(0, 7)}`; }, first = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), T = isoDay(new Date());
  put(el, html`<div class="tools"><a class="btn" href="${shift(-1)}">Previous</a><h2>${new Date(y, m - 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2><a class="btn" href="${shift(1)}">Next</a></div><div class="month">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => html`<b>${x}</b>`)}${Array.from({ length: first }, () => html`<div class="off"></div>`)}${Array.from({ length: n }, (_, i) => { const k = `${cur}-${pad2(i + 1)}`, ev = d.filter(e => e.starts_on <= k && e.ends_on >= k); return html`<div class="${k === T ? 'now' : ''} ${ev.length ? 'has' : ''}"><i>${i + 1}</i>${ev.map(e => html`<span class="ev ${e.kind}" title="${e.kind}: ${e.title}">${e.title}</span>`)}</div>`; })}</div>`);
};
V.grid = async el => {
  const draw = async (out, b) => {
    const d = await act('timetable.grid', b), days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    put(out, d.length ? html`<div class="week">${days.map(x => html`<section><h2>${x}</h2>${d.filter(s => s.day === x).map(s => html`<div class="slot"><time>${s.start_time}–${s.end_time}</time><b>${s.course}</b><span>${s.room} · ${b.batch_id || S.user.kind === 'student' ? s.faculty : s.batch}</span></div>`)}${!d.some(s => s.day === x) && html`<p class="nil">No classes</p>`}</section>`)}</div>` : html`<p class="nil">No classes are scheduled.</p>`);
  };
  if (mod('timetable').level) { const first = S.user.role !== 'faculty' && (await options('batches'))[0]; await ask(el, [F('batch_id', S.user.employee_id ? 'Batch (leave empty for my own classes)' : 'Batch', 'ref', { ref: 'batches', req: 0 })], 'Show', draw, { batch_id: first && first.id }); } else await draw(el, {});
};

/* ---------- Attendance, exams, completion, OBE ---------- */
const myCourses = async () => S.user.role === 'faculty' ? (await act('portal.faculty')).courses.map(c => ({ id: c.id, label: `${c.code} · ${c.name}` })) : options('courses');
async function askPairs(el, name, label, opts, more, btn, go, init = {}) { // select whose options are {id,label}
  const others = await Promise.all(more.map(f => control(f, init[f.name])));
  put(el, html`<form class="ask"><div class="field"><label for="ap_${name}">${label}</label><select id="ap_${name}" name="${name}" required><option value="">Choose…</option>${opts.map(o => html`<option value="${o.id}" ${new Raw(String(o.id) === String(init[name]) ? 'selected' : '')}>${o.label}</option>`)}</select></div>${others}<button class="primary">${btn}</button></form><div class="out"></div>`);
  const f = $('form', el), run = guard(async () => go($('.out', el), { ...await readForm(f, more), [name]: f.elements[name].value })); f.onsubmit = e => { e.preventDefault(); run(); }; if (init[name]) await run();
}
V.sheet = async (el, q) => askPairs(el, 'course_id', 'Course', await myCourses(), [F('date', 'Date', 'date')], 'Open sheet', async (out, b) => {
  const d = await act('attendance.sheet', b), ST = ['Present', 'Absent', 'Late', 'Excused'];
  put(out, d.rows.length ? html`<div class="tools"><p>${d.saved ? 'Already marked. You can correct it here.' : 'Everyone starts as present. Change only the exceptions.'}</p><span class="gap"></span><b id="cnt"></b><button class="primary" id="sv">Save attendance</button></div><div class="roll">${d.rows.map(r => html`<fieldset data-id="${r.id}"><legend>${r.name} <small>${r.roll_no}</small></legend>${ST.map(s => html`<label><input type="radio" name="s${r.id}" value="${s}" ${new Raw(s === r.status ? 'checked' : '')}><span>${s}</span></label>`)}</fieldset>`)}</div>` : html`<p class="nil">No active students take this course this semester.</p>`);
  if (!d.rows.length) return; const read = () => $$('fieldset', out).map(f => ({ id: +f.dataset.id, status: $('input:checked', f).value })), count = () => { const n = read().filter(r => r.status === 'Present' || r.status === 'Late').length; $('#cnt', out).textContent = `${n} of ${d.rows.length} present`; }; count(); out.onchange = count;
  $('#sv', out).onclick = guard(async () => toast((await act('attendance.save', { ...b, rows: read() })).message));
}, { date: isoDay(new Date()), course_id: q.get('course_id') });
V.summary = async el => ask(el, [F('course_id', 'Course', 'ref', { ref: 'courses', req: 0, none: 'All courses' })], 'Show', async (out, b) => { const d = await act('attendance.summary', b), low = d.rows.filter(r => r.pct < d.min).length; put(out, html`<p>${low} of ${d.rows.length} students are below ${d.min}%. Lowest first.</p>${grid(['Student', 'Roll no.', 'Batch', '#Classes', '#Attended', '#Attendance', 'Standing'], d.rows.map(r => [r.name, r.roll_no, r.batch, r.classes, r.attended, r.pct + '%', r.pct < d.min ? html`<span class="chip bad">Shortage</span>` : html`<span class="chip good">On track</span>`]))}`); });
V.marks = async (el, q) => {
  const mine = S.user.role === 'faculty' ? new Set((await myCourses()).map(c => c.id)) : null, ex = (await api('e/exams?size=200&f_published=0')).rows.filter(x => !mine || mine.has(x.course_id)).map(x => ({ id: x.id, label: x.name }));
  if (!ex.length) return put(el, html`<p class="nil">Every exam is published. Add a new exam to enter marks.</p>`);
  await askPairs(el, 'exam_id', 'Unpublished exam', ex, [], 'Open mark list', async (out, b) => {
    const d = await act('exam.sheet', b); if (!d.rows.length) return put(out, html`<p class="nil">No active students take this course this semester.</p>`);
    put(out, html`<div class="tools"><p>Out of ${d.exam.max_marks}. Leave blank if not marked yet.</p><span class="gap"></span><button class="primary" id="sv">Save marks</button></div>${grid(['Student', 'Roll no.', '#Marks', 'Absent'], d.rows.map(r => [r.name, r.roll_no, html`<input type="number" class="mk" data-id="${r.id}" min="0" max="${d.exam.max_marks}" step="0.5" value="${r.absent ? '' : r.marks ?? ''}" aria-label="Marks for ${r.name}" ${new Raw(r.absent ? 'disabled' : '')}>`, html`<input type="checkbox" data-ab="${r.id}" aria-label="${r.name} was absent" ${new Raw(r.absent ? 'checked' : '')}>`]))}`);
    $$('[data-ab]', out).forEach(c => c.onchange = () => { const i = $(`.mk[data-id="${c.dataset.ab}"]`, out); i.disabled = c.checked; if (c.checked) i.value = ''; });
    $('#sv', out).onclick = guard(async () => toast((await act('exam.save', { ...b, rows: $$('.mk', out).map(i => ({ id: +i.dataset.id, marks: i.value === '' ? null : +i.value, absent: $(`[data-ab="${i.dataset.id}"]`, out).checked })) })).message + ' Publish the exam when every student is marked.'));
  }, { exam_id: q.get('exam_id') });
};
V.marksheet = async el => {
  const draw = async (out, b) => { const d = await act('results', b); put(out, html`<div class="tools"><div class="kpis"><div><span>CGPA</span><b>${d.cgpa ?? '–'}</b></div><div><span>Credits earned</span><b>${d.earned}</b></div></div><span class="gap"></span><a class="btn" target="_blank" href="/print/marksheet/${d.student.id}">Print mark-sheet</a></div>${d.semesters.length ? d.semesters.map(s => panel(`Semester ${s.semester}, SGPA ${s.sgpa}`, grid(['Course', 'Code', '#Credits', '#Marks', 'Grade'], s.courses.map(c => [c.name, c.code, c.credits, c.pct + '%', c.grade])))) : html`<p class="nil">No published results yet.</p>`}`); };
  if (S.user.kind === 'student') await draw(el, {}); else await ask(el, [F('student_id', 'Student', 'ref', { ref: 'students' })], 'Show', draw);
};
V.clearance = async el => ask(el, [F('student_id', 'Student', 'ref', { ref: 'students' })], 'Check', async function go(out, b) {
  const d = await act('completion.check', b);
  put(out, panel(`${d.student.name}, ${d.student.roll_no}`, html`<p>${d.student.program} · ${d.student.batch} · CGPA ${d.cgpa ?? '–'}</p><ul class="checks">${d.checks.map(c => html`<li class="${c.ok ? 'ok' : 'no'}"><b>${c.label}</b><span>${c.detail}</span></li>`)}</ul>${d.done ? html`<p>This student has already completed.</p>` : mod('completion').level > 1 && html`<button class="primary" id="fin" ${new Raw(d.ready ? '' : 'disabled')}>Mark as completed</button>${!d.ready && html`<p class="hint">Clear every item above first.</p>`}`}`));
  if ($('#fin', out)) $('#fin', out).onclick = guard(async () => { if (!await confirmBox(`Mark ${d.student.name} as graduated?`, 'Mark as completed')) return; toast((await act('completion.complete', b)).message); optCache.clear(); await go(out, b); });
});
V.attainment = async el => ask(el, [F('course_id', 'Course', 'ref', { ref: 'courses' })], 'Calculate', async (out, b) => {
  const d = await act('obe.attainment', b); if (!d.cos.length) return put(out, html`<p class="nil">This course has no outcomes yet. Add COs, link them to exams and map them to POs.</p>`);
  put(out, html`${panel('Course outcomes', html`${grid(['Code', 'Outcome', `#Scored ${d.target}% or more`, '#Level'], d.cos.map(c => [c.code, c.statement, c.pct === null ? '–' : c.pct + '%', c.level ?? '–']))}<p class="hint">Level 3: 70% of students or more. Level 2: 60%. Level 1: 50%.</p>`)}${panel('Program outcomes', grid(['Code', 'Outcome', ...d.cos.map(c => '#' + c.code), '#Attainment'], d.pos.map(p => [p.code, p.statement, ...d.cos.map(c => p.links[c.code] || '–'), html`<b>${p.value ?? '–'}</b>`]), 'Map the course outcomes to program outcomes first.'))}`);
});

/* ---------- Boards ---------- */
V.pipeline = async el => {
  const d = await act('pipeline'), e = S.entities.applications, reload = () => V.pipeline(el);
  put(el, html`<div class="kan">${e.fields.find(f => f.name === 'status').opts.map(s => { const r = d.filter(x => x.status === s); return html`<section><h2>${s} <small>${r.length}</small></h2>${r.map(a => html`<button class="card" data-id="${a.id}"><b>${a.name}</b><span>${a.program} · ${a.last_score ?? '–'}%</span></button>`)}</section>`; })}</div>`);
  $$('.card', el).forEach(c => c.onclick = guard(async () => openRecord(e, await api('e/applications/' + c.dataset.id), reload)));
};
V.board = async el => {
  const e = S.entities.tasks, d = (await api('e/tasks?size=200&sort=due_on&dir=asc')).rows, reload = () => V.board(el), COL = ['To do', 'In progress', 'Done'], T = isoDay(new Date());
  put(el, html`<div class="tools"><span class="gap"></span>${e.create && html`<button class="primary" id="nt">Add a task</button>`}</div><div class="kan three">${COL.map(s => { const r = d.filter(t => t.status === s); return html`<section><h2>${s} <small>${r.length}</small></h2>${r.map(t => html`<div class="card"><button data-o="${t.id}"><b>${t.title}</b><span>${t.assignee_id__label}${t.due_on ? ' · ' + fdate(t.due_on) : ''}</span></button><div>${t.priority !== 'Normal' && chip(t.priority)}${s !== 'Done' && t.due_on && t.due_on < T && html`<span class="chip bad">Overdue</span>`}<span class="gap"></span>${e.edit && html`<select data-t="${t.id}" aria-label="Status of ${t.title}">${COL.map(c => html`<option ${new Raw(c === s ? 'selected' : '')}>${c}</option>`)}</select>`}</div></div>`)}</section>`; })}</div>`);
  $$('[data-o]', el).forEach(b => b.onclick = () => openRecord(e, d.find(t => t.id === +b.dataset.o), reload)); $$('[data-t]', el).forEach(s => s.onchange = guard(async () => { try { await api('e/tasks/' + s.dataset.t, { method: 'PUT', body: { status: s.value } }); } finally { await reload(); } }));
  if ($('#nt', el)) $('#nt', el).onclick = guard(() => editRecord(e, null, reload));
};
V.occupancy = async el => { const d = await act('hostel.occupancy'), hs = [...new Set(d.map(r => r.hostel))]; put(el, hs.map(h => { const r = d.filter(x => x.hostel === h), ok = r.filter(x => x.status === 'Available'), used = r.reduce((a, x) => a + x.used, 0), beds = ok.reduce((a, x) => a + x.beds, 0); return panel(h, html`<p>${used} of ${beds} beds in use</p><div class="rooms">${r.map(x => html`<div class="${x.status !== 'Available' ? 'shut' : x.used >= x.beds ? 'full' : ''}"><b>${x.number}</b><span>${x.status !== 'Available' ? 'Maintenance' : x.used >= x.beds ? 'Full' : `${x.beds - x.used} free`}</span></div>`)}</div>`); })); if (!hs.length) put(el, html`<p class="nil">Add a hostel and its rooms first.</p>`); };

/* ---------- Finance, HR, library ---------- */
V.trial = async el => {
  const d = await act('trial'); put(el, html`${panel('Trial balance', grid(['Ledger', 'Type', '#Debit', '#Credit'], [...d.rows.map(r => [r.name, r.kind, r.debit ? inr(r.debit) : '', r.credit ? inr(r.credit) : '']), [html`<b>Total</b>`, '', html`<b>${inr(d.debit)}</b>`, html`<b>${inr(d.credit)}</b>`]]))}${panel('Send to Tally', html`<p>Downloads ledgers and vouchers as XML. In TallyPrime, choose Import, then Transactions.</p><form class="ask" action="/api/tally.xml">${await control(F('from', 'From', 'date'), isoDay(new Date(Date.now() - 30 * 864e5)))}${await control(F('to', 'To', 'date'), isoDay(new Date()))}<button class="primary">Download XML</button></form>`)}`);
};
V.payroll = async el => { put(el, panel('Run payroll', html`<p>Creates one payslip for each active employee: basic pay plus allowances, minus deductions and approved unpaid leave. People already paid for that month are skipped.</p><form class="ask"><div class="field"><label for="pm">Month</label><input type="month" id="pm" required value="${isoDay(new Date()).slice(0, 7)}"></div><button class="primary">Create payslips</button></form>`)); $('form', el).onsubmit = guard(async e => { e.preventDefault(); const m = $('#pm', el).value; if (!await confirmBox(`Create payslips for ${m}?`, 'Create payslips')) return; toast((await act('payroll.run', { month: m })).message); location.hash = '#/m/hr/payslips'; }); };
V.koha = async el => ask(el, [F('q', 'Title in Koha', 'text')], 'Search Koha', async (out, b) => { const d = await act('koha.search', b); put(out, grid(['Title', 'Author', 'ISBN', ''], d.map((r, i) => [r.title, r.author, r.isbn, mod('library').level > 1 && html`<button class="small" data-i="${i}">Add to catalogue</button>`]), 'Koha has no title like that.')); $$('[data-i]', out).forEach(x => x.onclick = guard(async () => { toast((await act('koha.import', d[x.dataset.i])).message); x.disabled = true; })); });

/* ---------- Messages & files ---------- */
V.inbox = async el => { const d = await act('inbox'); put(el, listOr(d, n => html`<li class="${n.seen ? '' : 'new'}">${n.link ? html`<a href="${n.link}"><span><b>${n.title}</b><br>${n.body}</span><small>${fdate(n.at)}</small></a>` : html`<span><b>${n.title}</b><br>${n.body}</span><small>${fdate(n.at)}</small>`}</li>`, 'No messages yet.')); if (S.unread) { await act('inbox.read'); S.unread = 0; const b = $('.bell b'); if (b) b.remove(); } };
V.compose = async el => {
  const b = await options('batches'), aud = [['Everyone', 'Everyone'], ['Students', 'All students'], ['Staff', 'All staff'], ...b.map(x => ['batch:' + x.id, 'Batch ' + x.label]), ...Object.entries(S.roles).filter(([k]) => !['student', 'applicant'].includes(k)).map(([k, l]) => ['role:' + k, 'Role: ' + l])];
  put(el, html`<form class="stack narrow"><div class="field"><label for="m_a">Send to</label><select id="m_a" name="audience">${aud.map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></div><div class="field"><label for="m_c">Channel</label><select id="m_c" name="channel"><option value="App">In the app</option><option value="Email">In the app and by email</option><option value="SMS">In the app and by SMS</option></select></div><div class="field"><label for="m_t">Title</label><input id="m_t" name="title" required maxlength="120"></div><div class="field"><label for="m_b">Message</label><textarea id="m_b" name="body" rows="5" required maxlength="2000"></textarea></div><button class="primary">Send notice</button></form>${panel('Email and SMS queue', html`<p>Email and SMS wait in a queue until you send them through your gateway, which is set under Institute Setup.</p><button id="fl">Send queued messages</button>`)}`);
  $('form', el).onsubmit = guard(async e => { e.preventDefault(); const s = e.target.elements.audience; toast((await act('message.send', { ...Object.fromEntries(new FormData(e.target)), audience_label: s.selectedOptions[0].text })).message); e.target.reset(); }); $('#fl', el).onclick = guard(async () => toast((await act('outbox.flush')).message));
};
V.upload = async el => { put(el, html`<form class="stack narrow"><div class="field"><label for="u_f">File (up to 10 MB)</label><input type="file" id="u_f" required></div><div class="field"><label for="u_d">Folder</label><input id="u_d" maxlength="100"></div><div class="field"><label for="u_v">Who can open it</label><select id="u_v"><option value="Private">Only me</option><option value="Staff">All staff</option>${S.user.kind === 'employee' && html`<option value="Everyone">Staff and students</option>`}</select></div><button class="primary">Upload</button></form>`); $('form', el).onsubmit = guard(async e => { e.preventDefault(); await upload($('#u_f', el).files[0], { folder: $('#u_d', el).value, visibility: $('#u_v', el).value }); toast('File uploaded.'); location.hash = '#/m/files/files'; }); };

/* ---------- Elections & surveys ---------- */
V.ballot = async el => {
  const d = await act('election.list'); if (!d.length) return put(el, html`<p class="nil">No elections at the moment.</p>`);
  put(el, d.map(e => { const tot = e.candidates.reduce((a, c) => a + (c.votes || 0), 0), top = Math.max(...e.candidates.map(c => c.votes || 0)), tie = tot && e.candidates.filter(c => c.votes === top).length > 1; return panel(`${e.title}: ${e.position}`, html`<p>${chip(e.status)} ${e.turnout} votes cast. ${e.description}</p>${e.status === 'Closed' ? html`${bars([...e.candidates].sort((a, b) => b.votes - a.votes).map(c => ({ label: c.name, value: c.votes })))}<p><b>${!tot ? 'No votes were cast.' : tie ? 'The result is a tie.' : `Elected: ${e.candidates.find(c => c.votes === top).name}`}</b></p>` : html`<form data-e="${e.id}" class="cands">${e.candidates.map(c => html`<label><input type="radio" name="c" value="${c.id}" required ${new Raw(e.voted === false ? '' : 'disabled')}><span><b>${c.name}</b><small>${c.batch} · ${c.symbol}</small>${c.manifesto}</span></label>`)}${e.voted === false ? html`<button class="primary">Cast my vote</button><p class="hint">Your vote is secret and cannot be changed.</p>` : html`<p class="hint">${e.voted ? 'You have voted. ' : ''}Results appear when voting closes.</p>`}</form>`}`); }));
  $$('form', el).forEach(f => f.onsubmit = guard(async e => { e.preventDefault(); const c = f.elements.c.value; if (!await confirmBox('Cast this vote? You cannot change it afterwards.', 'Cast my vote')) return; toast((await act('election.vote', { election_id: +f.dataset.e, candidate_id: +c })).message); await V.ballot(el); }));
};
V.respond = async el => {
  const d = await act('survey.open'); if (!d.length) return put(el, html`<p class="nil">No surveys are waiting for you.</p>`);
  put(el, d.map(s => panel(s.title, html`<p>${s.intro} ${s.anonymous ? 'Your name is not stored with your answers.' : 'Your name is stored with your answers.'}</p><form data-s="${s.id}" class="stack narrow">${s.questions.map(q => q.kind === 'Text' ? html`<div class="field"><label for="q${q.id}">${q.question}</label><textarea id="q${q.id}" name="${q.id}" rows="3"></textarea></div>` : html`<fieldset class="scale"><legend>${q.question}</legend>${(q.kind === 'Yes / No' ? ['Yes', 'No'] : ['1', '2', '3', '4', '5']).map(v => html`<label><input type="radio" name="${q.id}" value="${v}" required><span>${v}</span></label>`)}${q.kind !== 'Yes / No' && html`<small>1 is poor, 5 is excellent</small>`}</fieldset>`)}<button class="primary">Submit response</button></form>`)));
  $$('form', el).forEach(f => f.onsubmit = guard(async e => { e.preventDefault(); toast((await act('survey.submit', { survey_id: +f.dataset.s, answers: Object.fromEntries(new FormData(f)) })).message); await V.respond(el); }));
};
V.results = async el => { const o = await options('surveys'); await askPairs(el, 'survey_id', 'Survey', o, [], 'Show results', async (out, b) => { const d = await act('survey.results', b); put(out, html`<p>${d.n} responses.${d.hidden ? ' Results of an anonymous survey appear after five responses, to protect the people who answered.' : ''}</p><div class="cols2">${d.questions.map(q => { const n = q.counts && q.counts.reduce((a, c) => a + c.value, 0); return panel(q.question, q.counts ? html`${bars(q.counts)}${q.kind === 'Rating 1-5' && n > 0 && html`<p>Average ${(q.counts.reduce((a, c) => a + c.label * c.value, 0) / n).toFixed(1)} of 5</p>`}` : listOr(q.texts, t => html`<li><span>${t}</span></li>`, 'No written answers.')); })}</div>`); }, { survey_id: o[0] && o[0].id }); };

/* ---------- Portals ---------- */
/* Phone home for students (design from StudentMobile): shown on narrow screens, fed by portal.student */
const narrow = () => matchMedia('(max-width: 860px)').matches;
const minsOf = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + m; };
const ICON = {
  attendance: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', timetable: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  fees: 'M3 6h18v12H3zM3 10h18', library: 'M4 5c3-1 6 0 8 2 2-2 5-3 8-2v13c-3-1-6 0-8 2-2-2-5-3-8-2zM12 7v13',
  admit: 'M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4z', exam: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7',
  report: 'M4 20h16M7 17v-5M12 17V7M17 17v-8', seat: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  support: 'M4 15v-3a8 8 0 0116 0v3M4 13h3v6H4zM17 13h3v6h-3z',
};
const mIcon = d => html`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;
const mTile = (module, label, icon, tab) => mod(module) ? html`<a class="mtile" href="${href(module, tab || firstTab(mod(module)))}">${mIcon(ICON[icon])}<span>${label}</span></a>` : '';
function studentMobile(d) {
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), h = now.getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const cur = (d.classes || []).find(c => minsOf(c.end_time) > nowM);
  const live = cur && minsOf(cur.start_time) <= nowM;
  const att = d.attendance === null ? 0 : d.attendance;
  return html`<div class="mhome">
    <header class="mhead"><div class="mmuted">${S.institute}</div><h1>${greet},<br>${S.user.name.split(' ')[0]}</h1></header>
    <section class="mnext">
      <div class="mmuted mon">${cur ? (live ? 'Ongoing class' : 'Next class') + ' · ' + cur.start_time : 'No more classes today'}</div>
      <div class="mnext-name">${cur ? cur.course : 'Enjoy your day'}</div>
      ${cur && html`<div class="mmuted">${cur.room} · ${cur.faculty}</div>`}
      <div class="mrow"><span>Attendance</span><strong>${d.attendance === null ? '–' : d.attendance + '%'} (min ${d.min}%)</strong></div>
      <div class="mbar"><i style="width:${Math.min(100, att)}%"></i></div>
    </section>
    <div class="mgrid">${mTile('attendance', 'Attendance', 'attendance')}${mTile('timetable', 'Timetable', 'timetable', 'grid')}${mTile('fees', 'Fees', 'fees')}${mTile('library', 'Library', 'library')}</div>
    <input class="msearch" id="msearch" type="search" placeholder="Search services" aria-label="Search services">
    <section><h2>Assessment</h2><div class="mgrid4">${mTile('exams', 'Admit card', 'admit')}${mTile('exams', 'Exam form', 'exam')}${mTile('exams', 'Report card', 'report', 'marksheet')}${mTile('exams', 'Seating plan', 'seat')}</div></section>
    ${d.due > 0 && html`<p class="nudge">Fees due: ${d.due}. <a href="${href('fees', firstTab(mod('fees')) || 'invoices')}">View fees</a></p>`}
    ${d.votes > 0 && html`<p class="nudge">Voting is open. <a href="${href('elections', firstTab(mod('elections')) || 'ballot')}">Vote now</a></p>`}
  </div>`;
}
function wireMobileSearch(out) {
  const q = $('#msearch', out); if (!q) return;
  q.oninput = () => $$('.mtile', out).forEach(t => t.hidden = !t.textContent.toLowerCase().includes(q.value.toLowerCase()));
}

V.student = async (el, q) => {
  const draw = async (out, b) => {
    const d = await act('portal.student', b), me = S.user.kind === 'student', L = (h, t) => me ? html`<a href="${h}">${t}</a>` : t;
    if (me && narrow()) { put(out, studentMobile(d)); wireMobileSearch(out); return; }
    put(out, html`<div class="hello"><h2>${me ? `Hello, ${d.student.name.split(' ')[0]}` : d.student.name}</h2><p>${d.student.program} · Semester ${d.student.semester} · ${d.student.roll_no}</p></div>${(d.votes > 0 || d.surveys > 0) && html`<p class="nudge">${d.votes > 0 && html`Voting is open. <a href="#/m/elections/ballot">Cast your vote</a>. `}${d.surveys > 0 && html`A survey is waiting. <a href="#/m/survey/respond">Give feedback</a>.`}</p>`}
    <div class="kpis"><div><span>Attendance</span><b>${d.attendance === null ? '–' : d.attendance + '%'}</b>${d.attendance !== null && d.attendance < d.min && html`<small class="chip bad">Below ${d.min}%</small>`}</div>${(me || d.cgpa !== null) && html`<div><span>CGPA</span><b>${d.cgpa ?? '–'}</b></div>`}${d.due !== null && html`<div><span>Fees due</span><b>${inr(d.due)}</b></div>`}<div><span>Books on loan</span><b>${d.loans.length}</b></div></div>
    <div class="cols2">${panel(`Classes today, ${d.day}`, listOr(d.classes, c => html`<li><span><b>${c.course}</b><br>${c.room} · ${c.faculty}</span><small>${c.start_time}–${c.end_time}</small></li>`, 'No classes today.'))}${panel('Assignments to submit', listOr(d.assignments, a => html`<li>${L('#/m/assignments/submissions', html`<span><b>${a.title}</b><br>${a.code}</span>`)}<small>Due ${fdate(a.due_on)}</small></li>`, 'Nothing to submit.'))}${panel('Coming up', listOr(d.upcoming, u => html`<li><span>${u.title}</span><small>${fdate(u.starts_on)}</small></li>`, 'No upcoming entries.'))}${d.loans.length > 0 && panel('Library books', listOr(d.loans, l => html`<li><span>${l.title}</span><small>Due ${fdate(l.due_on)}</small></li>`, ''))}
    ${me && panel('Quick requests', html`<div class="quick">${[['certificates', 'certificates', 'Request a certificate'], ['gate', 'gate_passes', 'Request a gate pass'], ['grievance', 'grievances', 'Raise a grievance'], ['scholarship', 'awards', 'Apply for a scholarship'], ['placement', 'drive_applications', 'Apply to a drive'], ['events', 'event_registrations', 'Register for an event'], ['fees', 'invoices', 'View fees'], ['library', 'books', 'Search the library']].map(([m, t, l]) => html`<a class="btn" href="${href(m, t)}">${l}</a>`)}</div>`)}</div>`);
  };
  if (S.user.kind === 'student') return draw(el, {});
  await ask(el, [F('student_id', 'Preview as student', 'ref', { ref: 'students' })], 'Show', draw, { student_id: q.get('sid') || ((await options('students'))[0] || {}).id });
};
V.faculty = async el => {
  const draw = async (out, b) => {
    const d = await act('portal.faculty', b), me = d.employee.id === S.user.employee_id;
    put(out, html`<div class="hello"><h2>${me ? `Hello, ${d.employee.name.split(' ')[0]}` : d.employee.name}</h2><p>${d.employee.designation}</p></div><div class="cols2">${panel(`Classes today, ${d.day}`, listOr(d.classes, c => html`<li><span><b>${c.course}</b><br>${c.batch} · ${c.room} · ${c.start_time}–${c.end_time}</span>${c.marked ? html`<span class="chip good">Marked</span>` : me && mod('attendance') && html`<a class="btn" href="#/m/attendance/sheet?course_id=${c.course_id}">Mark attendance</a>`}</li>`, 'No classes today.'))}${panel('My courses', listOr(d.courses, c => html`<li><span><b>${c.name}</b><br>${c.code} · Semester ${c.semester}</span><small>${c.students} students</small></li>`, 'No courses assigned.'))}${panel('To grade', listOr(d.grading, g => html`<li><a href="#/m/assignments/submissions?status=Submitted"><span>${g.title}</span><b>${g.n}</b></a></li>`, 'Nothing to grade.'))}${panel('Exams not yet published', listOr(d.exams, x => html`<li><a href="#/m/exams/marks?exam_id=${x.id}"><span>${x.name}</span><small>${fdate(x.held_on)}</small></a></li>`, 'All published.'))}${panel('My tasks', listOr(d.tasks, t => html`<li><a href="#/m/tasks/board"><span>${t.title}</span><small>${t.due_on ? fdate(t.due_on) : ''}</small></a></li>`, 'No open tasks.'))}${panel('Quick links', html`<div class="quick"><a class="btn" href="#/m/timetable/grid">My timetable</a><a class="btn" href="#/m/hr/leaves">Request leave</a><a class="btn" href="#/m/hr/payslips">Payslips</a><a class="btn" href="#/m/files/upload">Upload a file</a></div>`)}</div>`);
  };
  if (S.user.role === 'faculty') return draw(el, {});
  await ask(el, [F('employee_id', 'Staff member', 'ref', { ref: 'employees' })], 'Show', draw, { employee_id: mod('facultyportal').level ? ((await api('e/courses?size=1').catch(() => ({ rows: [] }))).rows[0] || {}).faculty_id || S.user.employee_id : S.user.employee_id });
};
V.applicant = async el => {
  const d = await act('portal.applicant');
  if (d.staff) return put(el, html`${panel('Online applications', html`<p>The form is ${d.open ? 'open' : 'closed'}. Applicants use the "Apply for admission" button on the sign-in page, then sign in to follow their progress.</p>${bars(d.counts)}`)}${mod('setup') && html`<a class="btn" href="#/m/setup/settings">Open or close admissions</a> `}<a class="btn" href="#/m/admission/pipeline">Go to the pipeline</a>`);
  const e = S.entities.applications, r = await api('e/applications/' + d.id), steps = ['Submitted', 'Under review', 'Shortlisted', 'Offered', 'Admitted'], at = steps.indexOf(d.status);
  put(el, html`<div class="hello"><h2>${d.app_no}</h2><p>${d.program}</p></div>${d.status === 'Rejected' ? html`<p class="nudge">We are sorry. Your application was not successful this time.</p>` : html`<ol class="steps">${steps.map((s, i) => html`<li class="${i < at ? 'past' : i === at ? 'on' : ''}">${s}</li>`)}</ol>`}${panel('Your application', html`<dl class="facts">${e.fields.filter(f => !['enquiry_id', 'entrance_score'].includes(f.name)).map(f => html`<div><dt>${f.label}</dt><dd>${show(f, r)}</dd></div>`)}</dl>${canEditRow(e, r) && html`<button class="primary" id="ed">Edit details or attach mark-sheet</button>`}`)}`);
  if ($('#ed', el)) $('#ed', el).onclick = guard(() => editRecord(e, r, () => V.applicant(el)));
};
const phone = (name, path, points) => async el => {
  put(el, html`<div class="phone-wrap"><div><h2>${name}</h2><ul class="points">${points.map(p => html`<li>${p}</li>`)}</ul>${panel('Install on a phone', html`<ol><li>Open <code>${location.origin}</code> in Chrome or Safari and sign in.</li><li>Android: open the browser menu and choose Install app. iPhone: tap Share, then Add to Home Screen.</li></ol><p class="hint">Phones can reach this address only after the server is hosted on your network or the internet. Android installs need HTTPS.</p>`)}</div><div class="phone"><iframe title="Phone preview" src="/#${path}"></iframe></div></div>`);
};
V.studentapp = phone('Student app', '/m/studentportal/student', ['Today’s classes, attendance and results', 'Fees, receipts and library loans', 'Assignments with file upload', 'Certificates, gate passes and grievances', 'Voting, surveys and events']);
V.facultyapp = phone('Faculty app', '/m/facultyportal/faculty', ['Today’s classes with one-tap attendance', 'Mark entry and grading', 'Timetable, tasks and notices', 'Leave requests and payslips']);
