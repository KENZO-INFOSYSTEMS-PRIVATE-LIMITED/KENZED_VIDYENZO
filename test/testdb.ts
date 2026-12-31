/* Throwaway databases for the tests. They need a PostgreSQL server on this computer, for example:
   docker run --rm -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:18 */
import { Client } from 'pg';

const SERVER = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/postgres';
if (!['127.0.0.1', 'localhost'].includes(new URL(SERVER).hostname)) { console.error('TEST_DATABASE_URL must be on this computer, so the tests can never touch real data.'); process.exit(1); }
const made: string[] = [];

export async function sql(url: string, text: string, params?: any[]): Promise<any[]> {
  const c = new Client({ connectionString: url }); await c.connect();
  try { return (await c.query(text, params)).rows; } finally { await c.end(); }
}
export async function newDb(): Promise<string> {
  const name = `vidyenzo_test_${process.pid}_${made.length}`; await sql(SERVER, `CREATE DATABASE ${name}`); made.push(name);
  const u = new URL(SERVER); u.pathname = '/' + name; return u.href;
}
export async function dropAll() { for (const n of made.splice(0)) await sql(SERVER, `DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); }
