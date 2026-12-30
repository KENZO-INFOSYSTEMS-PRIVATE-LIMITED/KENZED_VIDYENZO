import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { friendly } from './errors';

@Catch()
export class VidyenzoExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (res.headersSent) {
      res.destroy();
      return;
    }

    let status: number;
    let message: string;
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const resp = exception.getResponse();
      message =
        typeof resp === 'string'
          ? resp
          : (resp as { message?: string | string[] }).message
            ? Array.isArray((resp as { message?: string[] }).message)
              ? (resp as { message: string[] }).message[0]
              : String((resp as { message: string }).message)
            : status === 404
              ? 'Not found.'
              : 'Request failed.';
    } else {
      const f = friendly(exception);
      status = f.status;
      message = f.message;
    }

    res.setHeader('Cache-Control', 'no-store');
    if (status === 413) res.setHeader('Connection', 'close');

    if (/^\/(print|files)\//.test(req.url)) {
      res.status(status).type('text/plain; charset=utf-8').send(message);
    } else {
      res.status(status).json({ error: message });
    }
  }
}
