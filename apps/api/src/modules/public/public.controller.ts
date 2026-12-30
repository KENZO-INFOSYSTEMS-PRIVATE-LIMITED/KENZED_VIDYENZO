import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LOOPBACK } from '../../config/app.config';
import { cookieHeader, ensureJsonObject } from '../../common/http-utils';
import { PublicService } from './public.service';

@Controller('api/public')
export class PublicController {
  constructor(private readonly pub: PublicService) {}

  @Get('info')
  info(@Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.pub.info(LOOPBACK));
  }

  @Post('apply')
  apply(@Req() req: Request, @Res() res: Response): void {
    const b = ensureJsonObject(req);
    const r = this.pub.apply(b, req.socket.remoteAddress || '');
    res.setHeader('Set-Cookie', cookieHeader(r.token, 43200));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ app_no: r.app_no });
  }
}
