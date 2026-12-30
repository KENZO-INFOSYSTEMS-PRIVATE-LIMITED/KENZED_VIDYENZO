import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import type { DomainHelpers } from '../helpers';
import type { IntegrationsService } from '../integrations.service';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createCampusActions(db: DatabaseService, auth: AuthService, h: DomainHelpers, integrations: IntegrationsService) {
  return {
    'library.return'(b: any, u: SessionUser) {
      auth.need(u, 'library');
      const l = h.row('loans', b.id);
      if (l.status !== 'Issued') fail('Already returned.');
      const late = Math.max(0, Math.round((new Date(db.today()).getTime() - new Date(l.due_on).getTime()) / 864e5));
      const fine = db.money(late * Number(db.setting('fine_per_day', '2')));
      db.update('loans', l.id, { status: 'Returned', returned_on: db.today(), fine });
      db.run('UPDATE books SET available=available+1 WHERE id=?', l.book_id);
      return { message: fine ? `Returned ${late} days late. Fine: ₹${fine}.` : 'Book returned on time.' };
    },
    'library.renew'(b: any, u: SessionUser) {
      auth.need(u, 'library');
      const l = h.row('loans', b.id);
      if (l.status !== 'Issued') fail('Already returned.');
      if (l.due_on < db.today()) fail('This book is overdue. Return it first.');
      const d = db.addDays(db.today(), Number(db.setting('loan_days', '14')));
      db.update('loans', l.id, { due_on: d });
      return { message: `Renewed until ${d}.` };
    },
    async 'koha.search'(b: any, u: SessionUser) {
      auth.need(u, 'library', 1);
      if (!String(b.q || '').trim()) fail('Type a title to search for.');
      return integrations.kohaFetch(String(b.q).slice(0, 100));
    },
    'koha.import'(b: any, u: SessionUser) {
      auth.need(u, 'library');
      if (!b.koha_id || !b.title) fail('Nothing to import.');
      if (db.val('SELECT 1 FROM books WHERE koha_id=?', b.koha_id)) fail('This title is already in the catalogue.');
      db.insert('books', {
        accession_no: 'KOHA-' + Number(b.koha_id),
        title: String(b.title),
        author: b.author,
        isbn: b.isbn,
        publisher: b.publisher,
        copies: 1,
        available: 1,
        koha_id: Number(b.koha_id),
      });
      return { message: 'Added to the catalogue.' };
    },
    'hostel.vacate'(b: any, u: SessionUser) {
      auth.need(u, 'hostel');
      const a = h.row('hostel_allocations', b.id);
      if (a.status !== 'Active') fail('Already vacated.');
      db.update('hostel_allocations', a.id, { status: 'Vacated', to_date: db.today() });
      return { message: 'Bed vacated.' };
    },
    'hostel.occupancy'(_b: any, u: SessionUser) {
      auth.need(u, 'hostel', 1);
      return db.all(
        "SELECT h.name hostel,r.id,r.number,r.beds,r.status,(SELECT count(*) FROM hostel_allocations a WHERE a.room_id=r.id AND a.status='Active') used FROM hostel_rooms r JOIN hostels h ON h.id=r.hostel_id ORDER BY h.name,r.number",
      );
    },
    'visitor.out'(b: any, u: SessionUser) {
      auth.need(u, 'frontdesk');
      const v = h.row('visitors', b.id);
      if (v.out_at) fail('Already checked out.');
      db.update('visitors', v.id, { out_at: db.now() });
      return { message: `${v.name} checked out.` };
    },
    'gate.decide'(b: any, u: SessionUser) {
      auth.need(u, 'gate');
      const g = h.row('gate_passes', b.id);
      if (g.status !== 'Requested') fail('Already decided.');
      if (!['Approved', 'Rejected'].includes(b.decision)) fail('Choose a decision.');
      db.update('gate_passes', g.id, { status: b.decision });
      h.notify([h.studentUser(g.student_id)], `Gate pass ${b.decision.toLowerCase()}`, g.reason, '#/m/gate/gate_passes');
      return { message: `Pass ${b.decision.toLowerCase()}.` };
    },
    'gate.out'(b: any, u: SessionUser) {
      auth.need(u, 'gate');
      const g = h.row('gate_passes', b.id);
      if (g.status !== 'Approved') fail('This pass is not approved.');
      db.update('gate_passes', g.id, { status: 'Out', out_at: db.now() });
      return { message: 'Student marked out.' };
    },
    'gate.in'(b: any, u: SessionUser) {
      auth.need(u, 'gate');
      const g = h.row('gate_passes', b.id);
      if (g.status !== 'Out') fail('This student is not out.');
      db.update('gate_passes', g.id, { status: 'Returned', in_at: db.now() });
      return { message: db.today() > g.return_by ? 'Student marked in. They returned late.' : 'Student marked in.' };
    },
  };
}
