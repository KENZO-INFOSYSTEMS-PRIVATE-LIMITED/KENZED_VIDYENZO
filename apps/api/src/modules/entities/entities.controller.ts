import { Controller, Delete, Get, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ENTITIES } from '@vidyenzo/shared';
import { AuthService } from '../auth/auth.service';
import { ReadyGuard } from '../../common/auth.guard';
import { fail } from '../../common/errors';
import { csvCell, ensureJsonObject } from '../../common/http-utils';
import type { VidyenzoRequest } from '../../common/request.types';
import { EntitiesService } from './entities.service';

@Controller('api')
@UseGuards(ReadyGuard)
export class EntitiesController {
  constructor(
    private readonly entities: EntitiesService,
    private readonly auth: AuthService,
  ) {}

  private getEntity(name: string) {
    if (!Object.hasOwn(ENTITIES, name)) fail('Unknown record type.', 404);
    return ENTITIES[name];
  }

  private searchParams(req: VidyenzoRequest): URLSearchParams {
    return new URL(req.originalUrl, 'http://x').searchParams;
  }

  @Get('options/:ref')
  options(@Param('ref') ref: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.entities.options(req.user!, ref));
  }

  @Get('e/:entity')
  listOrExport(@Param('entity') raw: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (raw.endsWith('.csv')) {
      const e = this.getEntity(raw.slice(0, -4));
      const fs_ = this.entities.visible(e);
      const r = this.entities.list(req.user!, e, this.searchParams(req), true).rows;
      this.auth.audit(req.user!, 'export', e.key, null, `${r.length} rows`);
      const body =
        '\ufeff' +
        [
          fs_.map(f => csvCell(f.label)).join(','),
          ...r.map((x: any) => fs_.map(f => csvCell(f.ref || f.type === 'file' ? x[f.name + '__label'] : x[f.name])).join(',')),
        ].join('\r\n');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${e.key}.csv"`);
      res.status(200).type('text/csv; charset=utf-8').send(body);
      return;
    }
    const e = this.getEntity(raw);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.entities.list(req.user!, e, this.searchParams(req)));
  }

  @Post('e/:entity/import')
  importRows(@Param('entity') name: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    const e = this.getEntity(name);
    const b = ensureJsonObject(req);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ message: `${this.entities.importRows(req.user!, e, b.rows)} rows imported.` });
  }

  @Get('e/:entity/:id')
  one(@Param('entity') name: string, @Param('id') idStr: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (!/^\d+$/.test(idStr)) fail('Not found.', 404);
    const e = this.getEntity(name);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(this.entities.one(req.user!, e, Number(idStr)));
  }

  @Post('e/:entity')
  create(@Param('entity') name: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    const e = this.getEntity(name);
    const b = ensureJsonObject(req);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ id: this.entities.save(req.user!, e, null, b) });
  }

  @Put('e/:entity/:id')
  update(@Param('entity') name: string, @Param('id') idStr: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (!/^\d+$/.test(idStr)) fail('Not found.', 404);
    const e = this.getEntity(name);
    const b = ensureJsonObject(req);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ id: this.entities.save(req.user!, e, Number(idStr), b) });
  }

  @Delete('e/:entity/:id')
  remove(@Param('entity') name: string, @Param('id') idStr: string, @Req() req: VidyenzoRequest, @Res() res: Response): void {
    if (!/^\d+$/.test(idStr)) fail('Not found.', 404);
    const e = this.getEntity(name);
    this.entities.remove(req.user!, e, Number(idStr));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({});
  }
}
