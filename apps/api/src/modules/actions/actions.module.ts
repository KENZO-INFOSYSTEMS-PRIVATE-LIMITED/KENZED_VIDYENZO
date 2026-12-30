import { Global, Module } from '@nestjs/common';
import { DomainHelpers } from './helpers';
import { HooksService } from './hooks';
import { IntegrationsService } from './integrations.service';
import { ActionsService } from './actions.service';
import { ActionsController } from './actions.controller';

@Global()
@Module({
  controllers: [ActionsController],
  providers: [DomainHelpers, HooksService, IntegrationsService, ActionsService],
  exports: [DomainHelpers, HooksService, IntegrationsService, ActionsService],
})
export class ActionsModule {}
