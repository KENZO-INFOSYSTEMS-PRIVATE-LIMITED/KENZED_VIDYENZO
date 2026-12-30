import * as crypto from 'node:crypto';
import type { DatabaseService } from '../../../database/database.service';
import type { AuthService } from '../../auth/auth.service';
import type { DomainHelpers } from '../helpers';
import type { IntegrationsService } from '../integrations.service';
import { fail } from '../../../common/errors';
import type { SessionUser } from '../../../common/request.types';

export function createEngagementActions(db: DatabaseService, auth: AuthService, h: DomainHelpers, integrations: IntegrationsService) {
  return {
    'election.open'(b: any, u: SessionUser) {
      auth.need(u, 'elections');
      const e = h.row('elections', b.id);
      if (e.status !== 'Draft') fail('Voting has already been opened.');
      if (h.countOf('SELECT count(*) FROM candidates WHERE election_id=?', e.id) < 2) fail('Add at least two candidates.');
      db.update('elections', e.id, { status: 'Open' });
      h.notify(h.audience('Students').map(x => x.id), 'Voting is open', e.title, '#/m/elections/ballot');
      return { message: 'Voting is open.' };
    },
    'election.close'(b: any, u: SessionUser) {
      auth.need(u, 'elections');
      const e = h.row('elections', b.id);
      if (e.status !== 'Open') fail('Voting is not open.');
      db.update('elections', e.id, { status: 'Closed' });
      return { message: 'Voting closed. The result is now visible.' };
    },
    'election.list'(_b: any, u: SessionUser) {
      if (u.kind !== 'student') auth.need(u, 'elections', 1);
      return db.all<any>("SELECT id,title,position,voting_on,description,status,turnout FROM elections WHERE status<>'Draft' ORDER BY id DESC").map(e => ({
        ...e,
        voted: u.student_id ? !!db.val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id) : null,
        candidates: db
          .all<any>('SELECT c.id,c.symbol,c.manifesto,c.votes,s.name,b.name batch FROM candidates c JOIN students s ON s.id=c.student_id JOIN batches b ON b.id=s.batch_id WHERE c.election_id=? ORDER BY s.name', e.id)
          .map(c => {
            if (e.status !== 'Closed') delete c.votes;
            return c;
          }),
      }));
    },
    'election.vote'(b: any, u: SessionUser) {
      if (u.kind !== 'student') fail('Only students can vote.', 403);
      const e = h.row('elections', b.election_id);
      if (e.status !== 'Open') fail('Voting is not open.');
      if (db.val('SELECT status FROM students WHERE id=?', u.student_id) !== 'Active') fail('Only active students can vote.');
      if (!db.val('SELECT 1 FROM candidates WHERE id=? AND election_id=?', b.candidate_id, e.id)) fail('Choose a candidate.');
      if (db.val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id)) fail('You have already voted.');
      db.run('INSERT INTO election_voters VALUES(?,?)', e.id, u.student_id);
      db.run('UPDATE candidates SET votes=votes+1 WHERE id=?', b.candidate_id);
      db.run('UPDATE elections SET turnout=turnout+1 WHERE id=?', e.id);
      return { message: 'Your vote has been counted.', noAudit: true };
    },
    'survey.open'(_b: any, u: SessionUser) {
      return h.openSurveys(u);
    },
    'survey.submit'(b: any, u: SessionUser) {
      const s = h.openSurveys(u).find(x => x.id === Number(b.survey_id)) || fail('This survey is closed, or you have already responded.');
      db.run('INSERT INTO survey_respondents VALUES(?,?)', s.id, u.id);
      for (const q of s.questions) {
        const v = String((b.answers || {})[q.id] ?? '').trim().slice(0, 2000);
        if (q.kind !== 'Text' && !v) fail('Please answer every question.');
        if (q.kind === 'Rating 1-5' && !/^[1-5]$/.test(v)) fail('Ratings go from 1 to 5.');
        if (q.kind === 'Yes / No' && !['Yes', 'No'].includes(v)) fail('Answer yes or no.');
        if (v) db.run('INSERT INTO survey_answers VALUES(?,?,?,?,?)', crypto.randomUUID(), s.id, q.id, s.anonymous ? null : u.id, v);
      }
      return { message: 'Thank you. Your response is recorded.', noAudit: true };
    },
    'survey.results'(b: any, u: SessionUser) {
      auth.need(u, 'survey', 1);
      const s = h.row('surveys', b.survey_id, 'survey');
      const n = h.countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', s.id);
      if (s.anonymous && n && n < 5) return { survey: s.title, n, hidden: true, questions: [] };
      return {
        survey: s.title,
        n,
        questions: db.all<any>('SELECT * FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id).map(q => ({
          question: q.question,
          kind: q.kind,
          counts:
            q.kind === 'Text'
              ? null
              : (q.kind === 'Yes / No' ? ['Yes', 'No'] : ['1', '2', '3', '4', '5']).map(v => ({
                  label: v,
                  value: h.countOf('SELECT count(*) FROM survey_answers WHERE question_id=? AND value=?', q.id, v),
                })),
          texts: q.kind === 'Text' ? db.all<any>('SELECT value FROM survey_answers WHERE question_id=? ORDER BY id LIMIT 200', q.id).map(r => r.value) : null,
        })),
      };
    },
    'message.send'(b: any, u: SessionUser) {
      auth.need(u, 'messaging');
      if (!b.title || !b.body) fail('Write a title and a message.');
      if (!['App', 'Email', 'SMS'].includes(b.channel)) fail('Choose a channel.');
      const ids = h.audience(b.audience).map(r => r.id);
      if (!ids.length) fail('Nobody matches this audience.');
      h.notify(ids, b.title, b.body);
      let q = 0;
      if (b.channel !== 'App') {
        for (const id of ids) {
          const c = h.contact(id);
          if (h.queue(b.channel, b.channel === 'Email' ? c.email : c.phone, b.title, b.body)) q++;
        }
      }
      db.insert('messages', { title: b.title, body: b.body, audience: b.audience_label || b.audience, channel: b.channel, recipients: ids.length, sent_by: u.username, created_by: u.id });
      return { message: `Notice sent to ${ids.length} people in the app.${q ? ` ${q} ${b.channel} messages queued.` : ''}` };
    },
    async 'outbox.flush'(_b: any, u: SessionUser) {
      auth.need(u, 'messaging');
      return integrations.flushOutbox();
    },
    inbox(_b: any, u: SessionUser) {
      return db.all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id);
    },
    'inbox.read'(_b: any, u: SessionUser) {
      db.run('UPDATE notifications SET seen=1 WHERE user_id=?', u.id);
      return { noAudit: true };
    },
  };
}
