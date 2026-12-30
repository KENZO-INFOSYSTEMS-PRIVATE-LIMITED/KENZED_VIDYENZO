import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { DatabaseModule } from './database/database.module';
import { SeedService } from './database/seed.service';
import { AuthModule } from './modules/auth/auth.module';
import { ActionsModule } from './modules/actions/actions.module';
import { EntitiesModule } from './modules/entities/entities.module';
import { PublicModule } from './modules/public/public.module';
import { FilesModule } from './modules/files/files.module';
import { PrintModule } from './modules/print/print.module';
import { CsrfGuard } from './common/csrf.guard';
import { VidyenzoExceptionFilter } from './common/http-exception.filter';

@Module({
  imports: [DatabaseModule, AuthModule, ActionsModule, EntitiesModule, PublicModule, FilesModule, PrintModule],
  providers: [
    SeedService,
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_FILTER, useClass: VidyenzoExceptionFilter },
  ],
})
export class AppModule {}
