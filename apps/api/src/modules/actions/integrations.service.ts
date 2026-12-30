import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { fail } from '../../common/errors';

@Injectable()
export class IntegrationsService {
  constructor(private readonly db: DatabaseService) {}

  async kohaFetch(q: string) {
    const base = this.db.setting('koha_url').replace(/\/+$/, '');
    if (!base) fail('Koha is not connected. Add its address under Institute Setup → Settings.');
    let r: Response;
    try {
      r = await fetch(`${base}/api/v1/biblios?_per_page=20&q=${encodeURIComponent(JSON.stringify({ title: { '-like': `%${q}%` } }))}`, {
        headers: {
          Accept: 'application/json',
          Authorization: 'Basic ' + Buffer.from(this.db.setting('koha_user') + ':' + this.db.setting('koha_password')).toString('base64'),
        },
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
    } catch {
      fail('Koha did not respond. Check the address and that its REST API is switched on.', 502);
    }
    if (!r.ok) fail(`Koha refused the request (HTTP ${r.status}). Check the API user and its permissions.`, 502);
    const d = await r.json().catch(() => fail('Koha sent an unexpected reply.', 502));
    return (Array.isArray(d) ? d : []).map((b: any) => ({
      koha_id: b.biblio_id,
      title: b.title,
      author: b.author,
      isbn: b.isbn,
      publisher: b.publisher,
    }));
  }

  async flushOutbox() {
    const url = this.db.setting('gateway_url');
    if (!url) fail('No email/SMS gateway is connected. Add one under Institute Setup → Settings.');
    let ok = 0;
    let bad = 0;
    for (const m of this.db.all<any>("SELECT * FROM outbox WHERE status='Queued' ORDER BY id LIMIT 50")) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.db.setting('gateway_token') },
          body: JSON.stringify({ channel: m.channel, to: m.recipient, subject: m.subject, body: m.body }),
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        this.db.update('outbox', m.id, { status: 'Sent' });
        ok++;
      } catch (e: any) {
        this.db.update('outbox', m.id, { status: 'Failed', error: String(e.message).slice(0, 200) });
        bad++;
      }
    }
    return { message: `${ok} sent, ${bad} failed.` };
  }
}
