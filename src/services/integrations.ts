import nodemailer from 'nodemailer';
import { all, insert, update, setting } from '../core/db';
import { fail } from '../core/errors';

/* Email goes straight to a mail server when SMTP_URL is set. SMS, and email without SMTP_URL, go to the gateway address in Settings. */
const SMTP_URL = process.env.SMTP_URL || '';
const mailer = SMTP_URL ? nodemailer.createTransport({ url: SMTP_URL, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 } as any) : null;
const canSend = (channel: string) => (channel === 'Email' && !!mailer) || !!setting('gateway_url');

async function deliver(m) {
  if (m.channel === 'Email' && mailer) {
    await mailer.sendMail({ from: { name: setting('institute_name'), address: process.env.MAIL_FROM || setting('institute_email') }, to: m.recipient, subject: m.subject, text: m.body });
    return;
  }
  const r = await fetch(setting('gateway_url'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + setting('gateway_token') },
    body: JSON.stringify({ channel: m.channel, to: m.recipient, subject: m.subject, body: m.body }),
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

/** Sends a sign-in code now. The queue records that one was sent, never the code: staff who can read the queue could otherwise sign in as anyone. */
async function sendCode({ code, channel, recipient }: any) {
  const row = { channel, recipient, subject: 'Your sign-in code', body: '(The code is not kept.)' };
  try {
    await deliver({ ...row, body: `Your sign-in code is ${code}. It expires in 10 minutes. Never share it with anyone.` });
    insert('outbox', { ...row, status: 'Sent' });
  } catch (e) {
    console.error('A sign-in code could not be sent: ' + e.message);
    try { insert('outbox', { ...row, status: 'Failed', error: String(e.message).slice(0, 200) }); } catch { /* the server is stopping */ }
  }
}

async function kohaFetch(q) {
  const base = setting('koha_url').replace(/\/+$/, '');
  if (!base) fail('Koha is not connected. Add its address under Institute Setup → Settings.');
  let r;
  try {
    r = await fetch(`${base}/api/v1/biblios?_per_page=20&q=${encodeURIComponent(JSON.stringify({ title: { '-like': `%${q}%` } }))}`, {
      headers: {
        Accept: 'application/json',
        Authorization: 'Basic ' + Buffer.from(setting('koha_user') + ':' + setting('koha_password')).toString('base64'),
      },
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
  } catch {
    fail('Koha did not respond. Check the address and that its REST API is switched on.', 502);
  }
  if (!r.ok) fail(`Koha refused the request (HTTP ${r.status}). Check the API user and its permissions.`, 502);
  const d = await r.json().catch(() => fail('Koha sent an unexpected reply.', 502));
  return (Array.isArray(d) ? d : []).map(b => ({ koha_id: b.biblio_id, title: b.title, author: b.author, isbn: b.isbn, publisher: b.publisher }));
}

async function flushOutbox() {
  if (!canSend('Email')) fail('No email/SMS gateway is connected. Add one under Institute Setup → Settings.');
  let ok = 0;
  let bad = 0;
  // Without a gateway only email can go, so SMS stays queued and must not hold up the emails behind it
  for (const m of all(`SELECT * FROM outbox WHERE status='Queued' ${setting('gateway_url') ? '' : "AND channel='Email'"} ORDER BY id LIMIT 50`)) {
    try {
      await deliver(m);
      update('outbox', m.id, { status: 'Sent' });
      ok++;
    } catch (e) {
      update('outbox', m.id, { status: 'Failed', error: String(e.message).slice(0, 200) });
      bad++;
    }
  }
  return { message: `${ok} sent, ${bad} failed.` };
}

export { kohaFetch, flushOutbox, canSend, sendCode };
