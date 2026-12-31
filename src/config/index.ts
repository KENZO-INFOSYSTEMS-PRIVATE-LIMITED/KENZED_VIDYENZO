import path from 'node:path';

// Compiled file is dist/src/config/index.js, so the project root is three levels up.
const ROOT = path.resolve(__dirname, '..', '..', '..');
// Railway sets these itself: the first always, the second when a volume (permanent disk) is attached
const RAILWAY = !!process.env.RAILWAY_ENVIRONMENT_NAME;
const VOLUME = process.env.RAILWAY_VOLUME_MOUNT_PATH;
const DATA = process.env.VIDYENZO_DATA || VOLUME || path.join(ROOT, 'data');
const DATA_IS_TEMPORARY = RAILWAY && !VOLUME;
const PUBLIC = path.join(ROOT, 'public');

const PORT = Number(process.env.PORT || 4600);
const HOST = process.env.HOST || (RAILWAY ? '0.0.0.0' : '127.0.0.1');
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
const HTTPS = process.env.HTTPS ? process.env.HTTPS === '1' : RAILWAY; // set when a TLS proxy sits in front, so cookies are marked Secure
const TRUST_PROXY = process.env.TRUST_PROXY === '1'; // the proxy in front adds the visitor's real address
const ALLOW_DEMO = process.env.ALLOW_DEMO === '1';
// Behind a proxy the app listens on 127.0.0.1 yet is public, so the address alone does not make it private
const LOCAL = LOOPBACK && !HTTPS && !TRUST_PROXY;

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

const UPLOAD_TYPES = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

const SECURITY_HEADERS: Record<string, string> = {
  ...(HTTPS ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
};

export {
  ROOT,
  RAILWAY,
  DATA,
  DATA_IS_TEMPORARY,
  PUBLIC,
  PORT,
  HOST,
  LOCAL,
  HTTPS,
  TRUST_PROXY,
  ALLOW_DEMO,
  MAX_UPLOAD_BYTES,
  MAX_JSON_BYTES,
  STATIC_MIME,
  UPLOAD_TYPES,
  SECURITY_HEADERS,
};
