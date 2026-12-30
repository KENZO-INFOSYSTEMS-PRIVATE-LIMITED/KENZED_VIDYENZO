import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { fail } from './errors';

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.method !== 'GET' && !req.path.startsWith('/verify/') && req.headers['x-vidyenzo'] !== '1') {
      fail('Request refused.', 403);
    }
    return true;
  }
}
