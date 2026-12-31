import * as path from 'node:path';

// Monorepo root is 4 levels above apps/api/dist/config (or apps/api/src/config)
export const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
// Railway sets these itself: the first always, the second when a volume (permanent disk) is attached
export const RAILWAY = !!process.env.RAILWAY_ENVIRONMENT_NAME;
const VOLUME = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const DATA = process.env.VIDYENZO_DATA || VOLUME || path.join(ROOT, 'data');
export const DATA_IS_TEMPORARY = RAILWAY && !VOLUME;

export const PORT = Number(process.env.PORT || 4600);
export const HOST = process.env.HOST || (RAILWAY ? '0.0.0.0' : '127.0.0.1');
export const LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
export const HTTPS = process.env.HTTPS ? process.env.HTTPS === '1' : RAILWAY;
export const ALLOW_DEMO = process.env.ALLOW_DEMO === '1';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_JSON_BYTES = 4 * 1024 * 1024;

export const UPLOAD_TYPES: Record<string, string> = {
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

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
};
