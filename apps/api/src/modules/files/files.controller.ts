import { Controller, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { MAX_UPLOAD_BYTES } from '../../config/app.config';
import { ReadyGuard } from '../../common/auth.guard';
import { fail } from '../../common/errors';
import { readRawBody } from '../../common/http-utils';
import type { VidyenzoRequest } from '../../common/request.types';
import { FilesService } from './files.service';

@Controller()
@UseGuards(ReadyGuard)
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('api/upload')
  async upload(@Req() req: VidyenzoRequest, @Res() res: Response): Promise<void> {
    const q = new URL(req.originalUrl, 'http://x').searchParams;
    const buf = await readRawBody(req, MAX_UPLOAD_BYTES);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.files.saveFile(req.user!, q, buf));
  }

  @Get('files/:id')
  download(@Param('id') idStr: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (!/^\d+$/.test(idStr)) fail('Not found.', 404);
    this.files.serveFile(res, req.user!, idStr);
  }
}
