/* Authenticator-app codes (Google Authenticator, Microsoft Authenticator, FreeOTP). RFC 6238: 6 digits, 30 seconds, HMAC-SHA1. */
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { get, run } from './db';
import { fail } from './errors';
import { step, startSession } from './auth';

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;
const DIGITS = 6;

function base32(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHA[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of s.toUpperCase().replace(/=+$/, '')) {
    const i = ALPHA.indexOf(c); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function codeAt(secret: Buffer, counter: number): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secret).update(c).digest();
  const off = h[h.length - 1] & 15;
  const n = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(n % 10 ** DIGITS).padStart(DIGITS, '0');
}

// Accepts the current code and one step either side (clock drift), and never the same step twice.
function verifyCode(secretB32: string, code: string, lastStep: number): number | null {
  const secret = unbase32(secretB32);
  const now = Math.floor(Date.now() / 1000 / STEP);
  const given = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return null;
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    const want = codeAt(secret, s);
    if (crypto.timingSafeEqual(Buffer.from(want), Buffer.from(given))) return s;
  }
  return null;
}

function uri(account: string, secretB32: string) {
  const label = encodeURIComponent('Vidyenzo:' + account);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=Vidyenzo&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}

/* Setup: make a new secret (only until it is confirmed) and return a QR image to scan. */
async function setupTotp(token: string) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Sign in with your code first.', 403);
  const account = (get('SELECT username FROM users WHERE id=?', s.user_id) || {}).username || 'user';
  const done = get('SELECT confirmed FROM totp WHERE user_id=?', s.user_id);
  if (done && done.confirmed) fail('Authenticator is already set up. Enter its code.', 400);
  const secret = base32(crypto.randomBytes(20));
  run('INSERT INTO totp(user_id, secret, confirmed, last_step) VALUES(?,?,0,0) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret, confirmed=0, last_step=0', s.user_id, secret);
  const otpauth = uri(account, secret);
  return { secret, otpauth, qr: await QRCode.toDataURL(otpauth, { margin: 1, width: 220 }) };
}

/* Confirm setup with the first code from the app, then sign in. */
function confirmTotp(token: string, code: string) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Sign in with your code first.', 403);
  const t = get('SELECT secret, last_step FROM totp WHERE user_id=? AND confirmed=0', s.user_id) || fail('Start the authenticator setup again.', 400);
  const used = verifyCode(t.secret, code, t.last_step);
  if (used === null) fail('That code is not correct. Check the code in your app.', 401);
  run('UPDATE totp SET confirmed=1, last_step=? WHERE user_id=?', used, s.user_id);
  run('DELETE FROM auth_steps WHERE token=?', crypto.createHash('sha256').update(token).digest('hex'));
  return startSession(s.user_id, 'code');
}

/* Sign in with the app's code (after a confirmed setup). */
function loginTotp(token: string, code: string) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Sign in with your code first.', 403);
  const t = get('SELECT secret, last_step FROM totp WHERE user_id=? AND confirmed=1', s.user_id) || fail('Set up the authenticator first.', 400);
  const used = verifyCode(t.secret, code, t.last_step);
  if (used === null) fail('That code is not correct. Check the code in your app.', 401);
  run('UPDATE totp SET last_step=? WHERE user_id=?', used, s.user_id);
  run('DELETE FROM auth_steps WHERE token=?', crypto.createHash('sha256').update(token).digest('hex'));
  return startSession(s.user_id, 'code');
}

function totpState(userId: number): boolean {
  const r = get('SELECT confirmed FROM totp WHERE user_id=?', userId);
  return !!(r && r.confirmed);
}

export { setupTotp, confirmTotp, loginTotp, totpState, codeAt, unbase32 };
