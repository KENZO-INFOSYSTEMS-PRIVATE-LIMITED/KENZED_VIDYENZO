import { Controller, Get, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { ReadyGuard } from '../../common/auth.guard';
import { fail } from '../../common/errors';
import type { VidyenzoRequest } from '../../common/request.types';
import { PrintService } from './print.service';

@Controller()
export class PrintController {
  constructor(
    private readonly printService: PrintService,
    private readonly auth: AuthService,
  ) {}

  @Get('verify/:code')
  verify(@Param('code') code: string, @Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).type('text/html; charset=utf-8').send(this.printService.verify(code));
  }

  @Get('print/:kind/:id')
  @UseGuards(ReadyGuard)
  render(@Param('kind') kind: string, @Param('id') idStr: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (!/^\d+$/.test(idStr)) fail('Not found.', 404);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).type('text/html; charset=utf-8').send(this.printService.render(req.user!, kind, Number(idStr)));
  }

  @Get('api/tally.xml')
  @UseGuards(ReadyGuard)
  tally(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    this.auth.need(req.user!, 'accounting', 1);
    const q = new URL(req.originalUrl, 'http://x').searchParams;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="vidyenzo-tally.xml"');
    res.status(200).type('application/xml; charset=utf-8').send(this.printService.tally(q.get('from'), q.get('to')));
  }
}
