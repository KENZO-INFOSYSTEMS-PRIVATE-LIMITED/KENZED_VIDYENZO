'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DATA, UPLOAD_TYPES, SECURITY_HEADERS } = require('../config');
const { get, val, insert } = require('./db');
const { ENTITIES } = require('../domain/model');
const A = require('./auth');
const { fail } = require('./errors');

function saveFile(u, q, buf) {
  if (!buf.length) fail('That file is empty.');
  const name = path.basename(String(q.get('name') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')).slice(0, 150);
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!UPLOAD_TYPES[ext]) fail('Allowed files: PDF, images, Office documents, text, CSV and ZIP.');
  // "Linked" files are visible only through the record they are attached to
  const vis = ['Private', 'Staff', 'Everyone'].includes(q.get('visibility')) && u.kind !== 'applicant' ? q.get('visibility') : 'Linked';
  if (vis === 'Everyone' && u.kind !== 'employee') fail('Only staff can share a file with everyone.', 403);
  const stored = crypto.randomUUID();
  fs.writeFileSync(path.join(DATA, 'uploads', stored), buf);
  const id = insert('files', {
    name,
    folder: String(q.get('folder') || '').slice(0, 100) || null,
    visibility: vis,
    size: buf.length,
    mime: UPLOAD_TYPES[ext],
    owner_id: u.id,
    stored,
    created_by: u.id,
  });
  A.audit(u, 'upload', 'files', id, name);
  return { id, name };
}

function mayReadFile(u, f) {
  if (f.owner_id === u.id || f.visibility === 'Everyone' || (f.visibility === 'Staff' && u.kind === 'employee')) return true;
  if (f.visibility !== 'Linked') return false;
  for (const e of Object.values(ENTITIES)) {
    for (const c of e.fields) {
      if (c.type === 'file') {
        const a = A.access(u, e);
        if (a.where !== null && val(`SELECT 1 FROM ${e.key} t WHERE t.${c.name}=? AND ${a.where}`, f.id)) return true;
      }
    }
  }
  return false;
}

function serveFile(res, u, fileId) {
  const f = get('SELECT * FROM files WHERE id=?', fileId);
  if (!f || !mayReadFile(u, f)) fail('That file was not found.', 404);
  const disk = path.join(DATA, 'uploads', f.stored);
  if (!fs.existsSync(disk)) fail('That file is missing from storage.', 404);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': f.mime,
    'Content-Length': f.size,
    'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  });
  return fs.createReadStream(disk).pipe(res);
}

module.exports = { saveFile, mayReadFile, serveFile };
