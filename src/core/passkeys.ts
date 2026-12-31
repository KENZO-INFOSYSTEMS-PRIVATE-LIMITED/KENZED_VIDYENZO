/* Fingerprint or face sign-in (WebAuthn passkeys). The device keeps the biometric; the server keeps only a public key. */
import crypto from 'node:crypto';
import { all, get, run } from './db';
import { fail } from './errors';
import { step, startSession } from './auth';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';

const CHALLENGE_TTL = 5 * 60e3;
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const b64 = (u8: Uint8Array) => Buffer.from(u8).toString('base64url');
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));

/* Relying party: the site the passkey belongs to. Set WEBAUTHN_RP_ID and WEBAUTHN_ORIGIN in production;
   without them they are taken from the request, which is fine for local development. */
export function rpFrom(requestOrigin: string | undefined) {
  const origin = process.env.WEBAUTHN_ORIGIN || requestOrigin;
  if (!origin) fail('Fingerprint sign-in needs a secure address (HTTPS).', 400);
  let rpID = process.env.WEBAUTHN_RP_ID;
  if (!rpID) {
    try { rpID = new URL(origin).hostname; } catch { fail('Fingerprint sign-in needs a valid address.', 400); }
  }
  return { rpID, origin, rpName: 'Vidyenzo' };
}

// A challenge is one-time: it is removed as soon as it is read, so a captured response cannot be replayed
function saveChallenge(userId: number, kind: string, challenge: string) {
  run('INSERT INTO webauthn_challenges VALUES(?,?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET challenge=excluded.challenge, expires=excluded.expires',
    userId, kind, challenge, Date.now() + CHALLENGE_TTL);
}
function takeChallenge(userId: number, kind: string): string {
  const r = get('SELECT challenge, expires FROM webauthn_challenges WHERE user_id=? AND kind=?', userId, kind);
  run('DELETE FROM webauthn_challenges WHERE user_id=? AND kind=?', userId, kind);
  if (!r || r.expires < Date.now()) fail('That request has expired. Try again.', 400);
  return r.challenge;
}

/* ---------- Turning fingerprint on (after a normal sign-in) ---------- */
async function registerOptions(user, rp) {
  const creds = all('SELECT cred_id FROM webauthn_credentials WHERE user_id=?', user.id);
  const opts = await generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: user.username,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: 'none',
    excludeCredentials: creds.map(c => ({ id: c.cred_id })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required', authenticatorAttachment: 'platform' },
  });
  saveChallenge(user.id, 'register', opts.challenge);
  return opts;
}

async function registerVerify(user, response, rp) {
  const expectedChallenge = takeChallenge(user.id, 'register');
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: true });
  } catch { fail('This device could not be set up for fingerprint sign-in.', 400); }
  if (!v.verified || !v.registrationInfo) fail('This device could not be set up for fingerprint sign-in.', 400);
  const c = v.registrationInfo.credential;
  run('INSERT INTO webauthn_credentials(cred_id, user_id, public_key, counter) VALUES(?,?,?,?)', c.id, user.id, b64(c.publicKey), c.counter);
  return { ok: 1 };
}

/* ---------- Signing in with fingerprint (after OTP, instead of MPIN) ---------- */
async function loginOptions(token, rp) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Sign in with your MPIN or code first.', 403);
  const creds = all('SELECT cred_id FROM webauthn_credentials WHERE user_id=?', s.user_id);
  if (!creds.length) fail('Fingerprint sign-in is not set up on this device.', 400);
  const opts = await generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: creds.map(c => ({ id: c.cred_id })),
    userVerification: 'required',
  });
  saveChallenge(s.user_id, 'login', opts.challenge);
  return opts;
}

async function loginVerify(token, response, rp) {
  const s = step(token);
  if (s.purpose !== 'verify') fail('Sign in with your MPIN or code first.', 403);
  const expectedChallenge = takeChallenge(s.user_id, 'login');
  const cred = get('SELECT cred_id, public_key, counter FROM webauthn_credentials WHERE cred_id=? AND user_id=?', String(response?.id || ''), s.user_id)
    || fail('This device is not set up for your account.', 401);
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      credential: { id: cred.cred_id, publicKey: fromB64(cred.public_key), counter: cred.counter },
      requireUserVerification: true,
    });
  } catch { fail('Fingerprint sign-in did not work. Use your MPIN instead.', 401); }
  if (!v.verified) fail('Fingerprint sign-in did not work. Use your MPIN instead.', 401);
  run('UPDATE webauthn_credentials SET counter=? WHERE cred_id=?', v.authenticationInfo.newCounter, cred.cred_id);
  run('DELETE FROM auth_steps WHERE token=?', sha(token));
  return startSession(s.user_id, 'code');
}

export { registerOptions, registerVerify, loginOptions, loginVerify };
