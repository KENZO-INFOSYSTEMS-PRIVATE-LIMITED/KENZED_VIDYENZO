import path from 'node:path';
import crypto from 'node:crypto';
import { UPLOAD_TYPES, SECURITY_HEADERS } from '../config';
import { get, val, run, tx, insert } from './db';
import { ENTITIES } from '../domain/model';
import * as A from './auth';
import { fail } from './errors';

function saveFile(u, q, buf) {
  if (!buf.length) fail('That file is empty.');
  const name = path.basename(String(q.get('name') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')).slice(0, 150);
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!UPLOAD_TYPES[ext]) fail('Allowed files: PDF, images, Office documents, text, CSV and ZIP.');
  // "Linked" files are visible only through the record they are attached to
  const vis = ['Private', 'Staff', 'Everyone'].includes(q.get('visibility')) && u.kind !== 'applicant' ? q.get('visibility') : 'Linked';
  if (vis === 'Everyone' && u.kind !== 'employee') fail('Only staff can share a file with everyone.', 403);
  return tx(() => {
    const id = insert('files', {
      name,
      folder: String(q.get('folder') || '').slice(0, 100) || null,
      visibility: vis,
      size: buf.length,
      mime: UPLOAD_TYPES[ext],
      owner_id: u.id,
      stored: crypto.randomUUID(),
      created_by: u.id,
    });
    run('INSERT INTO file_data VALUES(?,?)', id, buf);
    A.audit(u, 'upload', 'files', id, name);
    return { id, name };
  });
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
  const data = val('SELECT data FROM file_data WHERE file_id=?', f.id);
  if (!data) fail('That file is missing from storage.', 404);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': f.mime,
    'Content-Length': data.length,
    'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  });
  return res.end(data);
}

export { saveFile, mayReadFile, serveFile };
