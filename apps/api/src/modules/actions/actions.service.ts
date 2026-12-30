import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { fail } from '../../common/errors';
import type { SessionUser } from '../../common/request.types';
import { DomainHelpers } from './helpers';
import { HooksService } from './hooks';
import { IntegrationsService } from './integrations.service';
import {
  ASYNC,
  READS,
  createAcademicsActions,
  createAdminActions,
  createAdmissionsActions,
  createCampusActions,
  createEngagementActions,
  createFinanceActions,
  createHrActions,
  createPortalsActions,
} from './handlers';

@Injectable()
export class ActionsService {
  public readonly actions: Record<string, (b: any, u: SessionUser) => any>;

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    helpers: DomainHelpers,
    hooks: HooksService,
    integrations: IntegrationsService,
  ) {
    this.actions = {
      ...createAdmissionsActions(db, auth, helpers, hooks),
      ...createAdminActions(db, auth, helpers),
      ...createAcademicsActions(db, auth, helpers),
      ...createFinanceActions(db, auth, helpers),
      ...createHrActions(db, auth, helpers),
      ...createCampusActions(db, auth, helpers, integrations),
      ...createEngagementActions(db, auth, helpers, integrations),
      ...createPortalsActions(db, auth, helpers),
    };
  }

  async dispatch(name: string, body: Record<string, any>, u: SessionUser): Promise<any> {
    if (!Object.hasOwn(this.actions, name)) fail('Unknown action.', 404);
    const fn = this.actions[name];
    if (ASYNC.has(name)) {
      return await fn(body, u);
    }
    return this.db.tx(() => {
      const r = fn(body, u);
      if (!READS.has(name)) {
        this.auth.audit(
          r && r.noAudit ? { username: 'anonymous' } : u,
          name,
          null,
          r && r.noAudit ? null : Number(body.id) || null,
          r && r.noAudit ? '' : r && r.message,
        );
      }
      return r || {};
    });
  }
}
