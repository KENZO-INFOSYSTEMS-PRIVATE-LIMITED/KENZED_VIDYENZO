import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthService } from '../modules/auth/auth.service';
import { fail } from './errors';
import { extractToken } from './http-utils';
import type { VidyenzoRequest } from './request.types';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<VidyenzoRequest>();
    const token = extractToken(req);
    const u = this.auth.userFrom(token);
    if (!u) fail('Please sign in.', 401);
    req.user = u;
    req.vzToken = token;
    return true;
  }
}

@Injectable()
export class ReadyGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<VidyenzoRequest>();
    const token = extractToken(req);
    const u = this.auth.userFrom(token);
    if (!u) fail('Please sign in.', 401);
    if (u.must_change) fail('Set a new password first.', 403);
    req.user = u;
    req.vzToken = token;
    return true;
  }
}
