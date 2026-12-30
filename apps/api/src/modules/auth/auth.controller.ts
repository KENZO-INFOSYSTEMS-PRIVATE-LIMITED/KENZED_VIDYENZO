import { Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { LOOPBACK } from '../../config/app.config';
import { DatabaseService } from '../../database/database.service';
import { AuthGuard } from '../../common/auth.guard';
import { fail } from '../../common/errors';
import { cookieHeader, ensureJsonObject, extractToken } from '../../common/http-utils';
import type { VidyenzoRequest } from '../../common/request.types';
import { AuthService } from './auth.service';

@Controller('api')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly db: DatabaseService,
  ) {}

  @Post('login')
  login(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    const b = ensureJsonObject(req);
    const token = this.auth.login(b.username, b.password, req.socket.remoteAddress || '');
    res.setHeader('Set-Cookie', cookieHeader(token, 43200));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: 1 });
  }

  @Post('demo-login')
  demoLogin(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    const isDemo = this.db.setting('demo') === '1';
    if (!isDemo || !LOOPBACK) fail('Not available.', 404);
    const b = ensureJsonObject(req);
    const id = this.db.val<number>('SELECT min(id) FROM users WHERE role=? AND active=1', b.role);
    if (!id) fail('No demo login for this role.');
    res.setHeader('Set-Cookie', cookieHeader(this.auth.startSession(id), 43200));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: 1 });
  }

  @Post('logout')
  logout(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    this.auth.logout(extractToken(req));
    res.setHeader('Set-Cookie', cookieHeader('', 0));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({});
  }

  @Post('password')
  @UseGuards(AuthGuard)
  changePassword(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    const u = req.user!;
    const b = ensureJsonObject(req);
    if (!this.auth.check(b.current, this.db.val<string>('SELECT hash FROM credentials WHERE user_id=?', u.id))) {
      fail('Your current password is not correct.');
    }
    this.auth.checkStrength(b.password);
    if (b.password === b.current) fail('Choose a different password.');
    this.auth.setPassword(u.id, b.password, false);
    this.auth.audit(u, 'change password', 'users', u.id);
    res.setHeader('Set-Cookie', cookieHeader(this.auth.startSession(u.id), 43200));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ message: 'Password changed.' });
  }

  @Get('boot')
  @UseGuards(AuthGuard)
  boot(@Req() req: VidyenzoRequest, @Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.auth.buildBoot(req.user!));
  }
}
