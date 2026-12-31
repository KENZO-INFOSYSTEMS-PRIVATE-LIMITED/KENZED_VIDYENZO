import type { Request } from 'express';
import { HTTPS, RAILWAY } from '../config/app.config';
import { Fail, fail } from './errors';

export const cookieHeader = (t: string, age: number): string =>
  `vz=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${HTTPS ? '; Secure' : ''}`;

export const extractToken = (req: Request): string | undefined =>
  (/(?:^|;\s*)vz=([^;]+)/.exec(req.headers.cookie || '') || [])[1];

/** The visitor's address. Railway's proxy puts it in X-Real-IP; elsewhere that header could be made up. */
export const clientIp = (req: Request): string =>
  (RAILWAY && String(req.headers['x-real-ip'] || '')) || req.socket.remoteAddress || '';

export const csvCell = (v: unknown): string => {
  let s = v ?? '';
  if (typeof s === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${String(s).replace(/"/g, '""')}"`;
};

export function readRawBody(req: Request, max: number): Promise<Buffer> {
  return new Promise((ok, no) => {
    const chunks: Buffer[] = [];
    let n = 0;
    req.on('data', (d: Buffer) => {
      n += d.length;
      if (n > max) {
        no(new Fail(413, `That is too large. The limit is ${Math.round(max / 1048576)} MB.`));
        req.pause();
      } else {
        chunks.push(d);
      }
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', no);
  });
}

export function ensureJsonObject(req: Request): Record<string, any> {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) {
    fail('Send JSON.', 415);
  }
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    fail('That request could not be read.');
  }
  return b;
}
