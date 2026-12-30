import { all, run, val, insert, update, setting, today, now, addDays, money } from '../../core/db';
import { fail, need } from '../../core/auth';
import { row, notify, studentUser } from '../helpers';
import { kohaFetch } from '../../services/integrations';

export const actions: Record<string, (b: any, u: any) => any> = {
  'library.return'(b, u) {
    need(u, 'library');
    const l = row('loans', b.id);
    if (l.status !== 'Issued') fail('Already returned.');
    const late = Math.max(0, Math.round((+new Date(today()) - +new Date(l.due_on)) / 864e5));
    const fine = money(late * Number(setting('fine_per_day', 2)));
    update('loans', l.id, { status: 'Returned', returned_on: today(), fine });
    run('UPDATE books SET available=available+1 WHERE id=?', l.book_id);
    return { message: fine ? `Returned ${late} days late. Fine: ₹${fine}.` : 'Book returned on time.' };
  },
  'library.renew'(b, u) {
    need(u, 'library');
    const l = row('loans', b.id);
    if (l.status !== 'Issued') fail('Already returned.');
    if (l.due_on < today()) fail('This book is overdue. Return it first.');
    const d = addDays(today(), Number(setting('loan_days', 14)));
    update('loans', l.id, { due_on: d });
    return { message: `Renewed until ${d}.` };
  },
  async 'koha.search'(b, u) {
    need(u, 'library', 1);
    if (!String(b.q || '').trim()) fail('Type a title to search for.');
    return kohaFetch(String(b.q).slice(0, 100));
  },
  'koha.import'(b, u) {
    need(u, 'library');
    if (!b.koha_id || !b.title) fail('Nothing to import.');
    if (val('SELECT 1 FROM books WHERE koha_id=?', b.koha_id)) fail('This title is already in the catalogue.');
    insert('books', { accession_no: 'KOHA-' + Number(b.koha_id), title: String(b.title), author: b.author, isbn: b.isbn, publisher: b.publisher, copies: 1, available: 1, koha_id: Number(b.koha_id) });
    return { message: 'Added to the catalogue.' };
  },
  'hostel.vacate'(b, u) {
    need(u, 'hostel');
    const a = row('hostel_allocations', b.id);
    if (a.status !== 'Active') fail('Already vacated.');
    update('hostel_allocations', a.id, { status: 'Vacated', to_date: today() });
    return { message: 'Bed vacated.' };
  },
  'hostel.occupancy'(b, u) {
    need(u, 'hostel', 1);
    return all("SELECT h.name hostel,r.id,r.number,r.beds,r.status,(SELECT count(*) FROM hostel_allocations a WHERE a.room_id=r.id AND a.status='Active') used FROM hostel_rooms r JOIN hostels h ON h.id=r.hostel_id ORDER BY h.name,r.number");
  },
  'visitor.out'(b, u) {
    need(u, 'frontdesk');
    const v = row('visitors', b.id);
    if (v.out_at) fail('Already checked out.');
    update('visitors', v.id, { out_at: now() });
    return { message: `${v.name} checked out.` };
  },
  'gate.decide'(b, u) {
    need(u, 'gate');
    const g = row('gate_passes', b.id);
    if (g.status !== 'Requested') fail('Already decided.');
    if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.');
    update('gate_passes', g.id, { status: b.decision });
    notify([studentUser(g.student_id)], `Gate pass ${b.decision.toLowerCase()}`, g.reason, '#/m/gate/gate_passes');
    return { message: `Pass ${b.decision.toLowerCase()}.` };
  },
  'gate.out'(b, u) {
    need(u, 'gate');
    const g = row('gate_passes', b.id);
    if (g.status !== 'Approved') fail('This pass is not approved.');
    update('gate_passes', g.id, { status: 'Out', out_at: now() });
    return { message: 'Student marked out.' };
  },
  'gate.in'(b, u) {
    need(u, 'gate');
    const g = row('gate_passes', b.id);
    if (g.status !== 'Out') fail('This student is not out.');
    update('gate_passes', g.id, { status: 'Returned', in_at: now() });
    return { message: today() > g.return_by ? 'Student marked in. They returned late.' : 'Student marked in.' };
  },
};
