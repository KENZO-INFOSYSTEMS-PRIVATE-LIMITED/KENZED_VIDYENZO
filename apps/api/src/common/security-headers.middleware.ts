import type { Request, Response, NextFunction } from 'express';
import { SECURITY_HEADERS } from '../config/app.config';

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
  next();
}
