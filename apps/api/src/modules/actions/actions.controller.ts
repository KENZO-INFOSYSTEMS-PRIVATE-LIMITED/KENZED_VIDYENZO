import { Controller, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ReadyGuard } from '../../common/auth.guard';
import { ensureJsonObject } from '../../common/http-utils';
import type { VidyenzoRequest } from '../../common/request.types';
import { ActionsService } from './actions.service';

@Controller('api/action')
@UseGuards(ReadyGuard)
export class ActionsController {
  constructor(private readonly actions: ActionsService) {}

  @Post(':name')
  async execute(@Param('name') name: string, @Req() req: VidyenzoRequest, @Res() res: Response): Promise<void> {
    const body = ensureJsonObject(req);
    const result = await this.actions.dispatch(name, body, req.user!);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result ?? {});
  }
}
