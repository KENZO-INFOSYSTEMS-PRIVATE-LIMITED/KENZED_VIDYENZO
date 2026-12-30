import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type { Response } from 'express';
import { ENTITIES } from '@vidyenzo/shared';
import { UPLOAD_TYPES } from '../../config/app.config';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';

@Injectable()
export class FilesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  saveFile(u: SessionUser, q: URLSearchParams, buf: Buffer) {
    if (!buf.length) fail('That file is empty.');
    const name = path.basename(String(q.get('name') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')).slice(0, 150);
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!UPLOAD_TYPES[ext]) fail('Allowed files: PDF, images, Office documents, text, CSV and ZIP.');
    const vis = ['Private', 'Staff', 'Everyone'].includes(q.get('visibility') || '') && u.kind !== 'applicant' ? q.get('visibility')! : 'Linked';
    if (vis === 'Everyone' && u.kind !== 'employee') fail('Only staff can share a file with everyone.', 403);
    const stored = crypto.randomUUID();
    fs.writeFileSync(path.join(this.db.DATA, 'uploads', stored), buf);
    const id = this.db.insert('files', {
      name,
      folder: String(q.get('folder') || '').slice(0, 100) || null,
      visibility: vis,
      size: buf.length,
      mime: UPLOAD_TYPES[ext],
      owner_id: u.id,
      stored,
      created_by: u.id,
    });
    this.auth.audit(u, 'upload', 'files', id, name);
    return { id, name };
  }

  mayReadFile(u: SessionUser, f: any): boolean {
    if (f.owner_id === u.id || f.visibility === 'Everyone' || (f.visibility === 'Staff' && u.kind === 'employee')) return true;
    if (f.visibility !== 'Linked') return false;
    for (const e of Object.values(ENTITIES)) {
      for (const c of e.fields) {
        if (c.type === 'file') {
          const a = this.auth.access(u, e);
          if (a.where !== null && this.db.val(`SELECT 1 FROM ${e.key} t WHERE t.${c.name}=? AND ${a.where}`, f.id)) return true;
        }
      }
    }
    return false;
  }

  serveFile(res: Response, u: SessionUser, fileId: string): void {
    const f = this.db.get<any>('SELECT * FROM files WHERE id=?', fileId);
    if (!f || !this.mayReadFile(u, f)) fail('That file was not found.', 404);
    const disk = path.join(this.db.DATA, 'uploads', f.stored);
    if (!fs.existsSync(disk)) fail('That file is missing from storage.', 404);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Length', String(f.size));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    fs.createReadStream(disk).pipe(res);
  }
}
