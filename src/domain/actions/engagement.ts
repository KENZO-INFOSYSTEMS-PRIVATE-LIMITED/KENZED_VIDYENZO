import crypto from 'node:crypto';
import { all, run, val, insert, update } from '../../core/db';
import { fail, need } from '../../core/auth';
import { row, countOf, notify, audience, contact, queue, openSurveys } from '../helpers';
import { flushOutbox } from '../../services/integrations';

export const actions: Record<string, (b: any, u: any) => any> = {
  /* Elections: only a running total and a separate "has voted" list are stored, so a vote cannot be traced to a person */
  'election.open'(b, u) {
    need(u, 'elections');
    const e = row('elections', b.id);
    if (e.status !== 'Draft') fail('Voting has already been opened.');
    if (countOf('SELECT count(*) FROM candidates WHERE election_id=?', e.id) < 2) fail('Add at least two candidates.');
    update('elections', e.id, { status: 'Open' });
    notify(audience('Students').map(x => x.id), 'Voting is open', e.title, '#/m/elections/ballot');
    return { message: 'Voting is open.' };
  },
  'election.close'(b, u) {
    need(u, 'elections');
    const e = row('elections', b.id);
    if (e.status !== 'Open') fail('Voting is not open.');
    update('elections', e.id, { status: 'Closed' });
    return { message: 'Voting closed. The result is now visible.' };
  },
  'election.list'(b, u) {
    if (u.kind !== 'student') need(u, 'elections', 1);
    return all("SELECT id,title,position,voting_on,description,status,turnout FROM elections WHERE status<>'Draft' ORDER BY id DESC").map(e => ({
      ...e,
      voted: u.student_id ? !!val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id) : null,
      candidates: all('SELECT c.id,c.symbol,c.manifesto,c.votes,s.name,b.name batch FROM candidates c JOIN students s ON s.id=c.student_id JOIN batches b ON b.id=s.batch_id WHERE c.election_id=? ORDER BY s.name', e.id)
        .map(c => { if (e.status !== 'Closed') delete c.votes; return c; }),
    }));
  },
  'election.vote'(b, u) {
    if (u.kind !== 'student') fail('Only students can vote.', 403);
    const e = row('elections', b.election_id);
    if (e.status !== 'Open') fail('Voting is not open.');
    if (val('SELECT status FROM students WHERE id=?', u.student_id) !== 'Active') fail('Only active students can vote.');
    if (!val('SELECT 1 FROM candidates WHERE id=? AND election_id=?', b.candidate_id, e.id)) fail('Choose a candidate.');
    if (val('SELECT 1 FROM election_voters WHERE election_id=? AND student_id=?', e.id, u.student_id)) fail('You have already voted.');
    run('INSERT INTO election_voters VALUES(?,?)', e.id, u.student_id);
    run('UPDATE candidates SET votes=votes+1 WHERE id=?', b.candidate_id);
    run('UPDATE elections SET turnout=turnout+1 WHERE id=?', e.id);
    return { message: 'Your vote has been counted.', noAudit: true };
  },

  /* Surveys */
  'survey.open'(b, u) {
    return openSurveys(u);
  },
  'survey.submit'(b, u) {
    const s = openSurveys(u).find(x => x.id === Number(b.survey_id)) || fail('This survey is closed, or you have already responded.');
    run('INSERT INTO survey_respondents VALUES(?,?)', s.id, u.id);
    for (const q of s.questions) {
      const v = String((b.answers || {})[q.id] ?? '').trim().slice(0, 2000);
      if (q.kind !== 'Text' && !v) fail('Please answer every question.');
      if (q.kind === 'Rating 1-5' && !/^[1-5]$/.test(v)) fail('Ratings go from 1 to 5.');
      if (q.kind === 'Yes / No' && !['Yes', 'No'].includes(v)) fail('Answer yes or no.');
      if (v) run('INSERT INTO survey_answers VALUES(?,?,?,?,?)', crypto.randomUUID(), s.id, q.id, s.anonymous ? null : u.id, v);
    }
    return { message: 'Thank you. Your response is recorded.', noAudit: true };
  },
  'survey.results'(b, u) {
    need(u, 'survey', 1);
    const s = row('surveys', b.survey_id, 'survey');
    const n = countOf('SELECT count(*) FROM survey_respondents WHERE survey_id=?', s.id);
    if (s.anonymous && n && n < 5) return { survey: s.title, n, hidden: true, questions: [] };
    return {
      survey: s.title,
      n,
      questions: all('SELECT * FROM survey_questions WHERE survey_id=? ORDER BY position,id', s.id).map(q => ({
        question: q.question,
        kind: q.kind,
        counts: q.kind === 'Text' ? null : (q.kind === 'Yes / No' ? ['Yes', 'No'] : ['1', '2', '3', '4', '5']).map(v => ({ label: v, value: countOf('SELECT count(*) FROM survey_answers WHERE question_id=? AND value=?', q.id, v) })),
        texts: q.kind === 'Text' ? all('SELECT value FROM survey_answers WHERE question_id=? ORDER BY id LIMIT 200', q.id).map(r => r.value) : null,
      })),
    };
  },

  /* Messaging */
  'message.send'(b, u) {
    need(u, 'messaging');
    if (!b.title || !b.body) fail('Write a title and a message.');
    if (!['App', 'Email', 'SMS'].includes(b.channel)) fail('Choose a channel.');
    const ids = audience(b.audience).map(r => r.id);
    if (!ids.length) fail('Nobody matches this audience.');
    notify(ids, b.title, b.body);
    let q = 0;
    if (b.channel !== 'App') {
      for (const id of ids) {
        const c = contact(id);
        if (queue(b.channel, b.channel === 'Email' ? c.email : c.phone, b.title, b.body)) q++;
      }
    }
    insert('messages', { title: b.title, body: b.body, audience: b.audience_label || b.audience, channel: b.channel, recipients: ids.length, sent_by: u.username, created_by: u.id });
    return { message: `Notice sent to ${ids.length} people in the app.${q ? ` ${q} ${b.channel} messages queued.` : ''}` };
  },
  async 'outbox.flush'(b, u) {
    need(u, 'messaging');
    return flushOutbox();
  },
  inbox(b, u) {
    return all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id);
  },
  'inbox.read'(b, u) {
    run('UPDATE notifications SET seen=1 WHERE user_id=?', u.id);
    return { noAudit: true };
  },
};
