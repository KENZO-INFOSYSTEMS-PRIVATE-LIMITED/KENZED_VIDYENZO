/* Talks to PostgreSQL in its own thread. db.ts waits for each answer, so the business rules in this app run one after another
   and never see half of someone else's change. */
import { workerData } from 'node:worker_threads';
import { Client, types } from 'pg';

const { url, port, flag } = workerData;
types.setTypeParser(20, Number); // bigint
types.setTypeParser(1700, Number); // numeric
types.setTypeParser(16, v => (v === 't' ? 1 : 0) as any); // the app uses 1 and 0

let client: Client | null = null, inTx = false;

async function connect() {
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 15000, query_timeout: 25000, keepAlive: true });
  c.on('error', () => { if (client === c) client = null; }); // closed while idle; the next query connects again
  await c.connect();
  client = c;
}
// Errors sent by PostgreSQL itself have a severity; anything else means the connection failed
const lost = (e: any) => !e.severity || /^(08|57P|53)/.test(e.code || '');

async function query(sql: string, params: any[] | null) {
  for (let attempt = 0; ; attempt++) {
    if (!client) {
      if (inTx) { if (sql === 'ROLLBACK') { inTx = false; return []; } throw new Error('The connection was lost during a change.'); }
      try { await connect(); } catch (e: any) { if (attempt < 2 && lost(e)) { await new Promise(r => setTimeout(r, 500)); continue; } throw e; }
    }
    try {
      const r: any = params ? await client!.query(sql, params.map(p => p instanceof Uint8Array ? Buffer.from(p) : p)) : await client!.query(sql);
      if (sql.startsWith('BEGIN')) inTx = true;
      if (sql === 'COMMIT' || sql === 'ROLLBACK') inTx = false;
      if (sql === 'COMMIT' && r.command !== 'COMMIT') throw Object.assign(new Error('The change was not saved.'), { severity: 'ERROR' });
      return r.rows || [];
    } catch (e: any) {
      if (!lost(e)) throw e;
      const c = client; client = null; c?.end().catch(() => {});
      // Only repeat what cannot have changed anything
      if (attempt || inTx || !/^(SELECT|BEGIN)/.test(sql)) throw e;
    }
  }
}

port.on('message', async ({ id, sql, params }: any) => {
  let reply: any;
  try { reply = { id, rows: await query(sql, params) }; } catch (e: any) {
    reply = { id, error: { message: String(e.message || e.code || e), code: e.code, detail: e.detail, lost: lost(e) } };
  }
  port.postMessage(reply);
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
});
